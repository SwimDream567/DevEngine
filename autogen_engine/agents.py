"""
Agent 配置加载 + 创建 + 缓存

模型路由（按时段）、Agent 工具注册、实例管理。
"""

import logging
from contextvars import ContextVar
from datetime import datetime
from pathlib import Path

import yaml
from autogen_agentchat.agents import AssistantAgent
from autogen_ext.models.openai import OpenAIChatCompletionClient

from config import PROVIDERS
from tools import (
    write_file, read_file, list_files, list_directory,
    file_exists, append_file, search_in_file, run_command,
)

logger = logging.getLogger("devengine")


# ============================================================
# 模型路由 — 按时段 + 角色的最优成本策略
# ============================================================

def _get_time_slot() -> str:
    """获取当前时段：mimo_off_peak / glm_promo / glm_peak"""
    hour = datetime.now().hour
    if 0 <= hour < 8:
        return "mimo_off_peak"    # MiMo 0.8x
    elif 14 <= hour < 18:
        return "glm_peak"         # GLM 5.1 = 3x, 避开!
    else:
        return "glm_promo"        # GLM 5.1 = 1x (限时福利)


# ============================================================
# Agent 配置加载
# ============================================================

AGENTS_DIR = Path(__file__).parent.parent / "agents"

# 工具名 → 函数映射
TOOL_REGISTRY = {
    "write_file": write_file,
    "read_file": read_file,
    "list_directory": list_directory,
    "file_exists": file_exists,
    "append_file": append_file,
    "search_in_file": search_in_file,
    "run_command": run_command,
}


def _inject_mcp_tools():
    """将 MCP 工具注入 TOOL_REGISTRY（仅在已连接时生效）"""
    try:
        from mcp_manager import get_mcp_manager
        manager = get_mcp_manager()
        count = manager.register_tools_to_registry(TOOL_REGISTRY)
        if count > 0:
            print(f"  🔧 MCP: {count} 个工具已注入 TOOL_REGISTRY")
    except ImportError:
        pass
    except Exception as e:
        print(f"  ⚠️ MCP 工具注入失败: {e}")


def _load_agent_config(agent_dir: Path) -> dict:
    """从单个 Agent 目录加载配置（agent.yaml + system.md）"""
    yaml_path = agent_dir / "agent.yaml"
    md_path = agent_dir / "system.md"

    if not yaml_path.exists():
        return None

    with open(yaml_path, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)

    system_message = ""
    if md_path.exists():
        system_message = md_path.read_text(encoding="utf-8").strip()

    tool_names = cfg.get("tools", [])
    tool_funcs = [TOOL_REGISTRY[t] for t in tool_names if t in TOOL_REGISTRY]

    return {
        "name": cfg.get("name", agent_dir.name),
        "description": cfg.get("description", ""),
        "system_message": system_message,
        "providers": cfg.get("providers", {}),
        "tool_names": tool_names,
        "tool_funcs": tool_funcs,
    }


def load_all_agents() -> dict:
    """从 agents/ 目录加载所有 Agent 配置"""
    configs = {}
    if not AGENTS_DIR.exists():
        print(f"⚠️ Agent 目录不存在: {AGENTS_DIR}")
        return configs

    for agent_dir in sorted(AGENTS_DIR.iterdir()):
        if not agent_dir.is_dir():
            continue
        cfg = _load_agent_config(agent_dir)
        if cfg:
            configs[agent_dir.name] = cfg

    return configs


# 启动时加载一次
AGENT_CONFIG = load_all_agents()


# ============================================================
# Agent 创建
# ============================================================

def create_llm_client(provider_id: str, model: str) -> OpenAIChatCompletionClient:
    """为指定 Provider 创建 OpenAI 兼容的 ChatCompletionClient"""
    provider = PROVIDERS.get(provider_id)
    if not provider:
        raise ValueError(f"未知 provider: {provider_id}")

    kwargs = dict(
        model=model,
        api_key=provider.api_key,
        base_url=provider.base_url,
        timeout=120,
        max_retries=3,
        model_info={
            "vision": False,
            "function_calling": True,
            "json_output": True,
            "structured_output": True,
            "family": provider.name,
        },
    )

    # MiMo thinking mode 和 AutoGen 不兼容（reasoning_content 回传问题），关闭
    if "mimo" in provider_id:
        kwargs["extra_body"] = {"enable_thinking": False}

    return OpenAIChatCompletionClient(**kwargs)


def create_agent(agent_key: str, time_slot: str | None = None) -> AssistantAgent:
    """根据角色和时段创建配置好的 Agent（V4：从文件加载配置 + 注册 tools）"""
    config = AGENT_CONFIG[agent_key]
    slot = time_slot or _get_time_slot()
    route = config["providers"][slot]
    provider = PROVIDERS.get(route["provider_id"])
    client = create_llm_client(route["provider_id"], route["model"])

    tags = {
        "mimo_off_peak": "(MiMo非高峰0.8x)",
        "glm_promo":     "(GLM非高峰1x)",
        "glm_peak":      "(GLM高峰!避开5.1)",
    }
    tag = tags.get(slot, "")
    tools = config.get("tool_funcs", [])
    tool_names = config.get("tool_names", [])
    # 自动附加所有 MCP 工具
    mcp_tools = [v for k, v in TOOL_REGISTRY.items() if k.startswith("mcp_")]
    if mcp_tools:
        tools = tools + mcp_tools
    print(f"  🔧 [{config['name']}] → {provider.name} / {route['model']} {tag} [tools: {', '.join(tool_names) or 'none'}{f' + {len(mcp_tools)} MCP' if mcp_tools else ''}]")

    return AssistantAgent(
        name=config["name"],
        model_client=client,
        system_message=config["system_message"],
        description=config["description"],
        tools=tools,
        reflect_on_tool_use=True,
        max_tool_iterations=15,
    )


# ============================================================
# Agent 实例缓存（全局单例）+ ContextVar 隔离（V7）
# ============================================================

_agents_cache: dict[str, AssistantAgent] = {}

# V7: ContextVar 支持任务级别 Agent 工厂注入（asyncio 安全）
_agent_factory_var: ContextVar = ContextVar('agent_factory', default=None)


def get_agent(key: str, force_recreate: bool = False) -> AssistantAgent:
    """获取或创建 Agent（V7：支持任务级别隔离）"""
    factory = _agent_factory_var.get()
    if factory:
        return factory(key, force_recreate)
    if force_recreate or key not in _agents_cache:
        _agents_cache[key] = create_agent(key)
    return _agents_cache[key]


def create_all_agents() -> dict[str, AssistantAgent]:
    """预创建所有 Agent（根据当前时段）"""
    slot = _get_time_slot()
    tags = {
        "mimo_off_peak": "MiMo 非高峰 0.8x (00-08)",
        "glm_promo":     "GLM 非高峰 1x (08-14, 18-24)",
        "glm_peak":      "GLM 高峰避让 (14-18)",
    }
    print(f"\n🤖 初始化 AutoGen Agents... [{tags.get(slot, slot)}]")
    for key in AGENT_CONFIG:
        get_agent(key)
    print(f"  ✅ {len(_agents_cache)} 个 Agent 就绪")
    return _agents_cache
