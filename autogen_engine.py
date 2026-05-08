"""
DevEngine V6 — AutoGen 多 Agent 并行开发引擎

基于微软 AutoGen 0.10 (AgentChat) 构建：
- 7 个专业 Agent（planner/scaffold/frontend/backend/api_tester/ui_tester/reviewer）
- 项目感知 + 增量开发（V6 核心：采集项目上下文，基于已有代码增量开发）
- Agent 自主工具调用（write_file/read_file/run_command 等）
- 多厂模型路由（MiMo/GLM/DeepSeek 通过 OpenAI 兼容接口）
- 真正的并行：编译+测试+审查全并行、前后端并行修复
- 闭环修复：修复→重编译→重测试→重审查
- Agent 状态隔离：修复用全新实例，防止对话历史污染
- 24/7 守护进程 + tasks.json 任务队列

架构（V6 6 Phase）：
  Phase 0 (上下文采集): 采集项目结构、代码、风格 → ProjectContext
  Phase 1 (规划): Planner 基于项目现状规划增量 → API契约 → 写入 docs/
  Phase 2 (编码): Scaffold 智能跳过 → Frontend/Backend 增量并行（Agent 自主写文件）
  Phase 3 (验证): 编译+测试+审查 全并行
  Phase 4 (修复): 前后端并行修复 → 重验证 → 重测试（闭环）
  Phase 5 (提交): Git commit + 开发报告（含增量统计）
"""

import json
import os
import sys
import asyncio
import subprocess
import yaml
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Optional

# ============================================================
# 环境配置加载
# ============================================================
_env_path = Path(__file__).parent / ".env"
from dotenv import load_dotenv
load_dotenv(_env_path)

# ============================================================
# AutoGen 导入
# ============================================================
from autogen_agentchat.agents import AssistantAgent
from autogen_ext.models.openai import OpenAIChatCompletionClient

from config import PROVIDERS
from tools import (
    write_file, read_file, list_files, list_directory,
    file_exists, append_file, search_in_file, run_command,
    extract_json_from_text,
)
from code_writer import CodeWriter


# ============================================================
# 项目上下文（V6 核心：项目感知 + 增量开发）
# ============================================================

@dataclass
class ProjectContext:
    """项目上下文 — 贯穿所有 Phase 的项目感知数据"""
    # 基础信息
    project_dir: str
    is_new_project: bool
    tech_stack: list[str]
    file_count: int
    git_status: str

    # 结构感知
    directory_tree: str
    existing_files: dict[str, int]          # {相对路径: 行数}

    # 代码感知
    key_files: dict[str, str]               # {文件名: 内容(截断)}
    existing_entities: list[str]
    existing_controllers: list[str]
    existing_services: list[str]
    existing_vue_components: list[str]

    # 风格感知
    response_format: str | None
    base_controller: str | None
    package_name: str | None

    # Git 历史
    recent_commits: list[str]


def _get_directory_tree(project_dir: str, max_depth: int = 3) -> str:
    """获取目录树（排除 node_modules/target/.git）"""
    project_path = Path(project_dir)
    if not project_path.exists():
        return "(目录不存在)"
    lines = []
    for root, dirs, files in os.walk(project_dir):
        # 排除目录
        dirs[:] = [d for d in dirs if d not in
                   ("node_modules", "target", ".git", "__pycache__", ".idea", ".vscode")]
        rel = os.path.relpath(root, project_dir)
        depth = rel.count(os.sep) if rel != "." else 0
        if depth > max_depth:
            dirs.clear()
            continue
        indent = "  " * depth
        dirname = os.path.basename(root) if rel != "." else "."
        lines.append(f"{indent}{dirname}/")
        for f in files[:20]:  # 每个目录最多显示 20 个文件
            lines.append(f"{indent}  {f}")
        if len(files) > 20:
            lines.append(f"{indent}  ... ({len(files) - 20} 个文件省略)")
    return "\n".join(lines[:200])  # 总共最多 200 行


def _read_key_files(project_dir: str, tech_stack: list[str]) -> dict[str, str]:
    """读取关键配置文件内容（每个最多 3000 字符）"""
    key_files = {}
    candidates = ["pom.xml", "package.json", "application.yml", "application.properties",
                  "vite.config.ts", "vite.config.js", "tsconfig.json"]
    project_path = Path(project_dir)
    for name in candidates:
        path = project_path / name
        if path.exists():
            try:
                content = path.read_text(encoding="utf-8", errors="replace")
                key_files[name] = content[:3000]
            except Exception:
                pass
    return key_files


def _scan_java_classes(project_dir: str, layer: str) -> list[str]:
    """扫描 Java 项目中已有的类名（entity/controller/service）"""
    project_path = Path(project_dir)
    classes = []
    # 搜索 src/main/java/**/{layer}/*.java 或 **/{layer}/*.java
    for p in project_path.glob(f"src/main/java/**/{layer}/*.java"):
        classes.append(p.stem)
    if not classes:
        # 回退：搜索任意包含 layer 名的目录
        for p in project_path.glob(f"**/{layer}/*.java"):
            if "node_modules" not in str(p) and "target" not in str(p):
                classes.append(p.stem)
    return sorted(classes)


def _scan_vue_components(project_dir: str) -> list[str]:
    """扫描已有的 Vue 组件"""
    project_path = Path(project_dir)
    components = []
    for p in project_path.glob("src/**/*.vue"):
        if "node_modules" not in str(p):
            components.append(p.name)
    return sorted(components)


def _detect_response_format(project_dir: str) -> str | None:
    """检测统一响应格式类名（如 Result<T>、ApiResponse）"""
    project_path = Path(project_dir)
    for p in project_path.glob("src/main/java/**/*.java"):
        if "node_modules" in str(p) or "target" in str(p):
            continue
        try:
            content = p.read_text(encoding="utf-8", errors="replace")
            for pattern in [r'class\s+(Result|R<|ApiResponse|CommonResult|JsonResult|AjaxResult)\s*',
                            r'class\s+(\w+Result)\s*<', r'class\s+(\w+Response)\s*<']:
                m = __import__("re").search(pattern, content)
                if m:
                    return m.group(1).split("<")[0].strip()
        except Exception:
            pass
    return None


def _detect_package_name(project_dir: str) -> str | None:
    """检测 Java 包名（从已有 Java 文件提取 package 声明）"""
    project_path = Path(project_dir)
    for p in project_path.glob("src/main/java/**/*.java"):
        try:
            content = p.read_text(encoding="utf-8", errors="replace")
            for line in content.splitlines()[:5]:
                if line.startswith("package "):
                    return line.replace("package", "").replace(";", "").strip()
        except Exception:
            pass
    return None


def _detect_base_class(project_dir: str, suffix: str) -> str | None:
    """检测是否有 Base{suffix} 基类"""
    project_path = Path(project_dir)
    name = f"Base{suffix}"
    for p in project_path.glob(f"src/main/java/**/{name}.java"):
        return name
    return None


def _detect_missing_skeleton(ctx: "ProjectContext") -> list[str]:
    """检测缺失的骨架文件"""
    expected = {
        "Spring Boot": ["pom.xml"],
        "Vue": ["package.json"],
    }
    missing = []
    project_path = Path(ctx.project_dir)
    for tech in ctx.tech_stack:
        for file in expected.get(tech, []):
            if not (project_path / file).exists():
                missing.append(file)
    # 检查 Java 启动类
    has_application = any("Application" in f for f in ctx.existing_files)
    if "Spring Boot" in ctx.tech_stack and not has_application:
        missing.append("Application.java (启动类)")
    # 检查前端入口
    has_index_html = (project_path / "index.html").exists()
    if "Vue" in ctx.tech_stack and not has_index_html:
        missing.append("index.html")
    return missing


def _build_existing_code_summary(ctx: "ProjectContext") -> str:
    """构建已有代码摘要（传给 Agent 的上下文）"""
    parts = []
    parts.append(f"技术栈: {', '.join(ctx.tech_stack)}")
    parts.append(f"目录结构:\n{ctx.directory_tree}")

    if ctx.existing_entities:
        parts.append(f"已有 Entity: {', '.join(ctx.existing_entities)}")
    if ctx.existing_controllers:
        parts.append(f"已有 Controller: {', '.join(ctx.existing_controllers)}")
    if ctx.existing_services:
        parts.append(f"已有 Service: {', '.join(ctx.existing_services)}")
    if ctx.existing_vue_components:
        parts.append(f"已有 Vue 组件: {', '.join(ctx.existing_vue_components)}")
    if ctx.response_format:
        parts.append(f"统一响应格式: {ctx.response_format}")
    if ctx.package_name:
        parts.append(f"包名: {ctx.package_name}")

    # 关键文件摘要（每个最多 500 字符）
    if ctx.key_files:
        parts.append("关键配置文件:")
        for name, content in ctx.key_files.items():
            parts.append(f"  {name}:\n{content[:500]}")

    return "\n\n".join(parts)


def _get_recent_commits(project_dir: str, count: int = 5) -> list[str]:
    """获取最近的 git commit"""
    result = run_command(f"git log --oneline -{count}", cwd=project_dir, timeout=5)
    if result["returncode"] == 0 and result["stdout"].strip():
        return result["stdout"].strip().splitlines()
    return []


def _count_file_changes(project_dir: str) -> dict:
    """统计文件变更（基于 git diff）"""
    # 已修改文件
    r1 = run_command("git diff --name-only HEAD", cwd=project_dir, timeout=5)
    modified = r1["stdout"].strip().splitlines() if r1["returncode"] == 0 and r1["stdout"].strip() else []
    # 新增未追踪文件
    r2 = run_command("git ls-files --others --exclude-standard", cwd=project_dir, timeout=5)
    new_files = r2["stdout"].strip().splitlines() if r2["returncode"] == 0 and r2["stdout"].strip() else []
    return {"modified": modified, "new": new_files}


def _scan_existing_files(project_dir: str) -> dict[str, int]:
    """扫描已有代码文件及行数"""
    project_path = Path(project_dir)
    result = {}
    patterns = ["**/*.java", "**/*.vue", "**/*.ts", "**/*.xml", "**/*.yml", "**/*.json"]
    for pattern in patterns:
        for p in project_path.glob(pattern):
            if "node_modules" in str(p) or "target" in str(p):
                continue
            rel = str(p.relative_to(project_path))
            try:
                lines = len(p.read_text(encoding="utf-8", errors="replace").splitlines())
                result[rel] = lines
            except Exception:
                result[rel] = 0
    return result


# ============================================================
# 辅助函数（前置定义，避免 CLI 运行时的作用域问题）
# ============================================================

# 全局 Token 用量累加器（每次 run_dev 开始时重置）
_session_usage = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0}

def _extract_result_text(result) -> str:
    """从 Agent 运行结果中提取文本内容，同时累计 token 用量"""
    # 累计 token 用量到全局累加器
    try:
        if hasattr(result, 'messages'):
            for msg in result.messages:
                if hasattr(msg, 'models_usage') and msg.models_usage:
                    for u in msg.models_usage:
                        _session_usage["prompt_tokens"] += getattr(u, 'prompt_tokens', 0) or 0
                        _session_usage["completion_tokens"] += getattr(u, 'completion_tokens', 0) or 0
                        _session_usage["calls"] += 1
    except Exception:
        pass

    if hasattr(result, 'messages'):
        messages = result.messages
        if messages:
            last_msg = messages[-1]
            if hasattr(last_msg, 'content'):
                return last_msg.content
            return str(last_msg)
    elif isinstance(result, list) and result:
        last = result[-1]
        if hasattr(last, 'content'):
            return last.content
        return str(last)
    elif isinstance(result, str):
        return result
    else:
        return str(result)


def _extract_usage(result) -> dict:
    """从 Agent 运行结果中提取 token 用量统计"""
    usage = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0}
    try:
        if hasattr(result, 'messages'):
            for msg in result.messages:
                if hasattr(msg, 'models_usage') and msg.models_usage:
                    for u in msg.models_usage:
                        usage["prompt_tokens"] += getattr(u, 'prompt_tokens', 0) or 0
                        usage["completion_tokens"] += getattr(u, 'completion_tokens', 0) or 0
                        usage["calls"] += 1
    except Exception:
        pass
    return usage


def _format_contract(contract) -> str:
    """将 API 契约格式化为字符串"""
    if isinstance(contract, dict):
        return json.dumps(contract, ensure_ascii=False, indent=2)
    elif isinstance(contract, str):
        return contract
    else:
        return str(contract)


def _truncate(text: str, max_len: int) -> str:
    """截断长文本"""
    if len(text) <= max_len:
        return text
    return text[:max_len] + "\n...(截断)"


def _classify_build_errors(validation: dict, tests: dict) -> tuple[list, list]:
    """将编译错误和测试失败分为前端/后端两类

    Returns:
        (frontend_issues, backend_issues)
    """
    fe_issues = []
    be_issues = []

    # 编译错误分类
    build_errors = validation.get("build", {}).get("errors", []) if validation else []
    for err in build_errors:
        err_str = str(err).lower()
        if "not found" in err_str:
            continue
        if any(kw in err_str for kw in ["vue", ".ts", ".tsx", "vite", "webpack", "npm", "node_modules"]):
            fe_issues.append(f"【前端编译错误】\n{str(err)[:1500]}")
        elif any(kw in err_str for kw in ["java", ".xml", "maven", "pom", "spring"]):
            be_issues.append(f"【后端编译错误】\n{str(err)[:1500]}")
        else:
            # 无法分类，两边都加
            fe_issues.append(f"【编译错误】\n{str(err)[:1500]}")
            be_issues.append(f"【编译错误】\n{str(err)[:1500]}")

    # 测试失败分类
    api_test = extract_json_from_text(tests.get("api_test", "")) if tests else None
    ui_test = extract_json_from_text(tests.get("ui_test", "")) if tests else None
    review = extract_json_from_text(tests.get("review", "")) if tests else None

    api_verdict = api_test.get("verdict", "PASS") if api_test else "PASS"
    ui_verdict = ui_test.get("verdict", "PASS") if ui_test else "PASS"
    review_verdict = review.get("verdict", "PASS") if review else "PASS"

    if api_verdict == "FAIL":
        be_issues.append(f"【API 测试失败】\n{json.dumps(api_test, ensure_ascii=False, indent=2)[:1000]}")
    if ui_verdict == "FAIL":
        fe_issues.append(f"【UI 测试失败】\n{json.dumps(ui_test, ensure_ascii=False, indent=2)[:1000]}")
    if review_verdict == "FAIL":
        issues_text = json.dumps(review.get("issues", []), ensure_ascii=False, indent=2)[:1000]
        fe_issues.append(f"【代码审查问题】\n{issues_text}")
        be_issues.append(f"【代码审查问题】\n{issues_text}")

    return fe_issues, be_issues


def _build_fix_prompt(issues: list, project_dir: str, direction: str) -> str:
    """构建修复 prompt（V5：精简错误 + 引导 Agent 自主 read）

    Args:
        issues: 该方向的问题列表
        project_dir: 项目目录
        direction: "frontend" 或 "backend"
    """
    # 精简错误信息：只保留关键行
    concise = []
    for issue in issues:
        lines = issue.splitlines()
        error_lines = [l for l in lines if any(kw in l.lower()
                       for kw in ["error", "failed", "exception", "cannot", "错误", "失败"])]
        if error_lines:
            concise.append("\n".join(error_lines[:30]))
        else:
            concise.append("\n".join(lines[:10]))

    issues_text = "\n\n".join(concise)

    if direction == "frontend":
        return f"""前端构建失败或测试不通过，请修复。

项目目录：{project_dir}

错误信息（精简版，完整错误请自己 run_command 查看）：
{issues_text}

工作流程：
1. 用 run_command("npm run build 2>&1", cwd="{project_dir}") 查看完整错误
2. 用 list_directory 查看项目文件结构
3. 用 read_file 读取出错的 .vue/.ts 文件
4. 用 write_file 修复代码
5. 用 run_command("npm run build", cwd="{project_dir}") 验证修复
6. 如果还有错误，重复上述步骤"""
    else:
        return f"""后端编译失败或测试不通过，请修复。

项目目录：{project_dir}

错误信息（精简版，完整错误请自己 run_command 查看）：
{issues_text}

工作流程：
1. 用 run_command("mvn compile 2>&1", cwd="{project_dir}") 查看完整错误
2. 用 list_directory 查看项目文件结构
3. 用 read_file 读取出错的 .java 文件
4. 用 write_file 修复代码
5. 用 run_command("mvn compile", cwd="{project_dir}") 验证修复
6. 如果还有错误，重复上述步骤"""


def _all_pass(validation: dict, tests: dict) -> bool:
    """检查编译 + 测试 + 审查是否全部通过"""
    # 编译必须通过
    if not validation or not validation.get("build", {}).get("success"):
        return False

    # 测试和审查不能有 FAIL
    for key in ("api_test", "ui_test", "review"):
        text = tests.get(key, "") if tests else ""
        result = extract_json_from_text(text)
        if result and result.get("verdict") == "FAIL":
            return False

    return True


# ============================================================
# 1. 模型路由 — 按时段 + 角色的最优成本策略
# ============================================================
#
# 实际可用账户：MiMo Token Plan + GLM Coding Plan
# DS 仅体验(10元) / MiniMax 未续费 → 不纳入路由
#
# ┌──────────┬─────────────────┬──────────────────────────────────────────────────┐
# │ 时段     │ MiMo            │ GLM Coding Plan                                  │
# ├──────────┼─────────────────┼──────────────────────────────────────────────────┤
# │ 00-08    │ 0.8x (非高峰!)  │ GLM-5.1 = 1x, GLM-4.7 = 1x                      │
# │ 08-14    │ 1x (正常价)     │ GLM-5.1 = 1x (限时福利到6月底), GLM-4.7 = 1x     │
# │ 14-18    │ 1x (正常价)     │ GLM-5.1 = 3x (高峰!避免!), GLM-4.7 = 1x          │
# │ 18-24    │ 1x (正常价)     │ GLM-5.1 = 1x (限时福利到6月底), GLM-4.7 = 1x     │
# └──────────┴─────────────────┴──────────────────────────────────────────────────┘
#
# 路由策略（三时段）：
# 1. mimo_off_peak (00-08): MiMo 0.8x → 全部 MiMo（最省！）
# 2. glm_promo     (08-14, 18-24): GLM-5.1 仅 1x → 关键角色用 GLM-5.1
# 3. glm_peak      (14-18): GLM-5.1 = 3x → 避开! 关键角色回 MiMo, 编码用 GLM-4.7(1x)


def _get_time_slot() -> str:
    """获取当前时段：mimo_off_peak / glm_promo / glm_peak"""
    hour = datetime.now().hour
    if 0 <= hour < 8:
        return "mimo_off_peak"    # MiMo 0.8x
    elif 14 <= hour < 18:
        return "glm_peak"         # GLM 5.1 = 3x, 避开!
    else:
        return "glm_promo"        # GLM 5.1 = 1x (限时福利)


# Agent 配置 — 从 agents/ 目录动态加载（yaml + md 文件）
AGENTS_DIR = Path(__file__).parent / "agents"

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


def _load_agent_config(agent_dir: Path) -> dict:
    """从单个 Agent 目录加载配置（agent.yaml + system.md）

    Returns:
        {"name", "description", "system_message", "providers", "tools", "tool_funcs"}
    """
    yaml_path = agent_dir / "agent.yaml"
    md_path = agent_dir / "system.md"

    if not yaml_path.exists():
        return None

    with open(yaml_path, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)

    # 加载 system_message
    system_message = ""
    if md_path.exists():
        system_message = md_path.read_text(encoding="utf-8").strip()

    # 工具名 → 函数列表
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
    """从 agents/ 目录加载所有 Agent 配置

    Returns:
        {agent_key: {"name", "description", "system_message", "providers", ...}}
    """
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


def create_llm_client(provider_id: str, model: str) -> OpenAIChatCompletionClient:
    """为指定 Provider 创建 OpenAI 兼容的 ChatCompletionClient"""
    provider = PROVIDERS.get(provider_id)
    if not provider:
        raise ValueError(f"未知 provider: {provider_id}")

    # 非 OpenAI 模型需要提供 model_info
    return OpenAIChatCompletionClient(
        model=model,
        api_key=provider.api_key,
        base_url=provider.base_url,
        timeout=120,
        max_retries=3,
        # 所有 MiMo/GLM/DeepSeek/MiniMax 模型通用配置
        model_info={
            "vision": False,
            "function_calling": True,
            "json_output": True,
            "structured_output": True,
            "family": provider.name,
        },
    )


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
    print(f"  🔧 [{config['name']}] → {provider.name} / {route['model']} {tag} [tools: {', '.join(tool_names) or 'none'}]")

    return AssistantAgent(
        name=config["name"],
        model_client=client,
        system_message=config["system_message"],
        description=config["description"],
        tools=tools,
        reflect_on_tool_use=True,       # Agent 看到工具执行结果后继续推理
        max_tool_iterations=5,           # 最多连续调 5 次工具
    )


# ============================================================
# 2. Agent 实例缓存（全局单例）+ ContextVar 隔离（V7）
# ============================================================

_agents_cache: dict[str, AssistantAgent] = {}

# V7: ContextVar 支持任务级别 Agent 工厂注入（asyncio 安全）
_agent_factory_var: ContextVar = ContextVar('agent_factory', default=None)


def get_agent(key: str, force_recreate: bool = False) -> AssistantAgent:
    """获取或创建 Agent（V7：支持任务级别隔离）

    如果当前上下文设置了 agent_factory（通过 ContextVar），
    则使用任务级别的缓存；否则使用全局缓存。
    """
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


# ============================================================
# 3. 工作流阶段（V1: 集成代码落地）
# ============================================================

async def phase_env_check(project_dir: str) -> "ProjectContext":
    """Phase 0: 项目上下文采集（V6 重写）

    采集项目的完整上下文：结构、代码、风格、Git 历史。
    返回 ProjectContext 贯穿所有 Phase。
    """
    print("\n" + "=" * 60)
    print("🔍 Phase 0: 项目上下文采集")
    print("=" * 60)

    project_path = Path(project_dir)

    # 1. 基础检测
    is_new = not project_path.exists() or not any(
        p for p in project_path.iterdir() if p.name not in (".git",)
    )

    if is_new:
        print(f"  🆕 新项目，创建目录: {project_dir}")
        project_path.mkdir(parents=True, exist_ok=True)
        for subdir in ["src", "docs", "docs/plans", "docs/reports"]:
            (project_path / subdir).mkdir(parents=True, exist_ok=True)
        print("  ✅ 基础目录结构已创建")
    else:
        print(f"  📂 已有项目: {project_dir}")

    # 2. 目录树
    directory_tree = _get_directory_tree(project_dir)

    # 3. 技术栈检测
    _, tech_stack = _detect_tech_stack(project_dir)

    # 4. 文件扫描
    existing_files = _scan_existing_files(project_dir) if not is_new else {}
    file_count = len(existing_files)

    # 5. 关键文件内容
    key_files = _read_key_files(project_dir, tech_stack)

    # 6. 已有代码扫描
    existing_entities = _scan_java_classes(project_dir, "entity")
    existing_controllers = _scan_java_classes(project_dir, "controller")
    existing_services = _scan_java_classes(project_dir, "service")
    existing_vue_components = _scan_vue_components(project_dir)

    # 7. 风格检测
    response_format = _detect_response_format(project_dir) if not is_new else None
    base_controller = _detect_base_class(project_dir, "Controller") if not is_new else None
    package_name = _detect_package_name(project_dir) if not is_new else None

    # 8. Git 初始化/状态
    git_status = "not_a_repo"
    git_result = run_command("git status", cwd=str(project_dir), timeout=5)
    if git_result["returncode"] == 0:
        git_status = "clean"
        print("  📦 Git 仓库: 已初始化")
    else:
        print("  📦 初始化 Git 仓库...")
        init_result = run_command("git init", cwd=str(project_dir), timeout=10)
        if init_result["returncode"] == 0:
            git_status = "initialized"
            print("  ✅ Git 仓库已初始化")
        else:
            print(f"  ⚠️ Git 初始化失败: {init_result['stderr']}")

    # 9. Git 历史
    recent_commits = _get_recent_commits(project_dir)

    # 构造上下文
    ctx = ProjectContext(
        project_dir=project_dir,
        is_new_project=is_new,
        tech_stack=tech_stack,
        file_count=file_count,
        git_status=git_status,
        directory_tree=directory_tree,
        existing_files=existing_files,
        key_files=key_files,
        existing_entities=existing_entities,
        existing_controllers=existing_controllers,
        existing_services=existing_services,
        existing_vue_components=existing_vue_components,
        response_format=response_format,
        base_controller=base_controller,
        package_name=package_name,
        recent_commits=recent_commits,
    )

    # 打印摘要
    if is_new:
        print("  🆕 新项目，将从零开始")
    else:
        print(f"  🔧 技术栈: {', '.join(tech_stack) or '未知'}")
        print(f"  📊 文件数: {file_count}")
        if existing_entities:
            print(f"  📋 已有 Entity: {', '.join(existing_entities)}")
        if existing_controllers:
            print(f"  📋 已有 Controller: {', '.join(existing_controllers)}")
        if response_format:
            print(f"  🎨 响应格式: {response_format}")
        if package_name:
            print(f"  📦 包名: {package_name}")

    return ctx


def _detect_tech_stack(project_dir: str) -> tuple[str, list[str]]:
    """检测项目技术栈（V2 增强版）

    Returns:
        (tech_stack_str, technologies_list)
    """
    project_path = Path(project_dir)
    technologies = []

    # 检测 Spring Boot
    if (project_path / "pom.xml").exists() or (project_path / "build.gradle").exists():
        technologies.append("Spring Boot")

    # 检测前端框架
    if (project_path / "package.json").exists():
        try:
            pkg = json.loads((project_path / "package.json").read_text(encoding="utf-8"))
            deps = {**pkg.get("dependencies", {}), **pkg.get("devDependencies", {})}
            if "vue" in deps:
                technologies.append("Vue")
            if "react" in deps:
                technologies.append("React")
            if "angular" in deps:
                technologies.append("Angular")
            if "typescript" in deps or "ts-node" in deps:
                technologies.append("TypeScript")
        except Exception:
            pass

    # 检测 Python
    if (project_path / "requirements.txt").exists() or (project_path / "pyproject.toml").exists():
        technologies.append("Python")

    # 检测 Go
    if (project_path / "go.mod").exists():
        technologies.append("Go")

    # 检测文件类型（如果还没检测到）
    if not technologies:
        if list(project_path.glob("*.java")):
            technologies.append("Java")
        if list(project_path.glob("*.py")):
            technologies.append("Python")

    tech_str = " + ".join(technologies) if technologies else "new (空项目)"
    return tech_str, technologies


async def phase_plan(requirement: str, writer: CodeWriter, ctx: "ProjectContext") -> dict:
    """Phase 1: 需求规划（V6：基于项目现状规划）

    V6 改造：传入 ProjectContext，Planner 知道项目已有代码，
    只规划增量部分，避免重复已有接口。
    """
    print("\n" + "=" * 60)
    print("📋 Phase 1: 需求分析 + API 契约设计")
    print("=" * 60)

    # V6: 构建项目上下文描述
    context_desc = ""
    if not ctx.is_new_project:
        existing_summary = _build_existing_code_summary(ctx)
        context_desc = f"""
## 项目现状（必须阅读，只规划增量部分）

{existing_summary}

重要：
- 只规划【新增】的接口和模型，不要重复已有的
- 新接口应与已有接口风格保持一致
- 如果需求已由现有代码实现，指出哪些已完成、哪些需要补充
"""

    planner = get_agent("planner")
    result = await planner.run(
        task=f"""请分析以下需求，输出完整的 API 契约和开发计划：
{context_desc}
需求：{requirement}

请以 JSON 格式输出，包含：
{{
  "api_contract": {{
    "endpoints": [
      {{ "path": "/api/...", "method": "GET/POST/PUT/DELETE", "request": "...", "response": "..." }}
    ],
    "models": [...],
    "notes": "..."
  }},
  "tasks": [
    {{ "id": "fe-1", "title": "...", "parallel": true, "depends_on": [] }}
  ]
}}"""
    )

    # 提取结果文本
    content = _extract_result_text(result)
    plan = extract_json_from_text(content)

    if plan:
        # V1: 写入文件
        api_contract = plan.get("api_contract", {})
        if api_contract:
            writer.write_contract(api_contract)
        writer.write_plan(plan)
    else:
        plan = {"api_contract": content, "tasks": [], "raw": content}

    return plan


async def phase_scaffold(requirement: str, writer: CodeWriter, ctx: "ProjectContext") -> list[str]:
    """Phase 1.5: 骨架生成（V6：智能跳过已有文件）

    V6 改造：
    - 新项目：生成完整骨架（同 V5）
    - 已有项目：检测缺失骨架文件，只补缺，不覆盖已有文件
    """
    print("\n" + "=" * 60)
    print("🏗️  Phase 1.5: 项目骨架生成")
    print("=" * 60)

    project_dir = ctx.project_dir

    # V6: 已有项目检查是否需要骨架
    if not ctx.is_new_project:
        missing = _detect_missing_skeleton(ctx)
        if not missing:
            print("  ✅ 项目骨架完整，跳过 Scaffold")
            return []
        else:
            print(f"  📋 缺少骨架文件: {', '.join(missing)}")

        # 只生成缺失的骨架文件
        existing_files_list = "\n".join(f"- {f}" for f in ctx.key_files.keys())
        scaffold = get_agent("scaffold")
        result = await scaffold.run(
            task=f"""项目已有骨架，只需补充缺失文件。

项目目录：{project_dir}
目录结构：
{ctx.directory_tree}

已有的骨架文件（不要覆盖）：
{existing_files_list or '- 无'}

需要补充的文件：{', '.join(missing)}

只生成缺失的文件，用 write_file 写入。写完后用 file_exists 验证。"""
        )
    else:
        # 新项目：生成完整骨架
        scaffold = get_agent("scaffold")
        result = await scaffold.run(
            task=f"""请为以下需求生成 Spring Boot 3.x + Vue 3 + TypeScript + Element Plus 项目的完整骨架文件。

需求：{requirement}
项目目录：{project_dir}

请用 write_file 工具逐个写入骨架文件到 {project_dir}/ 下。
写完后用 file_exists 验证每个文件是否存在。"""
        )

    text = _extract_result_text(result)

    # V4 fallback: 检查 Agent 是否通过工具写入了文件
    project_path = Path(project_dir)
    code_files = (
        list(project_path.glob("pom.xml"))
        + list(project_path.glob("package.json"))
        + list(project_path.glob("src/**/*.java"))
        + list(project_path.glob("src/**/*.vue"))
        + list(project_path.glob("src/**/*.ts"))
        + list(project_path.glob("*.html"))
        + list(project_path.glob("*.ts"))
    )
    files = [str(f) for f in code_files]

    if not files:
        # Fallback: Agent 没用工具，尝试解析 markdown 代码块写入
        print("  ⚠️ Agent 未通过工具写入文件，尝试 fallback 解析...")
        files = writer.write_agent_output("Scaffold", text)

    print(f"\n  ✅ 骨架生成完成！写入 {len(files)} 个文件")
    return files


async def phase_code_parallel(api_contract: str, requirement: str, writer: CodeWriter,
                               ctx: "ProjectContext") -> dict:
    """Phase 2: 前后端并行开发（V6：基于现有代码增量开发）"""
    print("\n" + "=" * 60)
    print("💻 Phase 2: 前后端 ⚡ 并行开发")
    print("=" * 60)

    project_dir = ctx.project_dir

    # V6: 构建已有代码上下文
    existing_summary = _build_existing_code_summary(ctx) if not ctx.is_new_project else ""
    incremental_note = ""
    if not ctx.is_new_project:
        incremental_note = """
重要：
- 先用 list_directory 查看已有文件
- 用 read_file 读取已有的文件了解现有风格
- 只新增或修改必要的文件，不要重写已有文件
- 保持与现有代码的命名风格一致"""

    # 前端 Agent
    fe_context = f"""
## 已有项目上下文
{existing_summary}
""" if existing_summary else ""

    fe_task = get_agent("frontend_coder").run(
        task=f"""请{'在已有项目基础上增量' if not ctx.is_new_project else ''}开发前端代码。

需求：{requirement}
项目目录：{project_dir}
{fe_context}
请先用 read_file 读取 {project_dir}/docs/api-contract.md 获取 API 契约，
然后用 list_directory 查看项目结构，
最后用 write_file 逐个写入所有前端文件（.vue 和 .ts）。
{incremental_note}

写完后运行 npm install && npm run build 验证构建是否通过。"""
    )

    # 后端 Agent
    be_style_note = ""
    if not ctx.is_new_project:
        be_style_parts = []
        if ctx.response_format:
            be_style_parts.append(f"- 复用已有的 {ctx.response_format} 响应格式")
        if ctx.package_name:
            be_style_parts.append(f"- 新代码放在 {ctx.package_name} 包下")
        if ctx.base_controller:
            be_style_parts.append(f"- Controller 继承 {ctx.base_controller}")
        be_style_note = "\n".join(be_style_parts) if be_style_parts else "- 只新增文件，不要覆盖已有代码"

    be_task = get_agent("backend_coder").run(
        task=f"""请{'在已有项目基础上增量' if not ctx.is_new_project else ''}开发后端代码。

需求：{requirement}
项目目录：{project_dir}
{fe_context}
请先用 read_file 读取 {project_dir}/docs/api-contract.md 获取 API 契约，
然后用 list_directory 查看项目结构，
最后用 write_file 逐个写入所有 Java 文件。
{incremental_note}
{be_style_note}

写完后运行 mvn compile 验证编译是否通过。"""
    )

    # 🔥 前后端并行执行！
    fe_result, be_result = await asyncio.gather(fe_task, be_task)

    fe_text = _extract_result_text(fe_result)
    be_text = _extract_result_text(be_result)

    # V4 fallback: 检查 Agent 是否通过工具写入了代码文件
    project_path = Path(project_dir)
    fe_code_files = list(project_path.glob("src/**/*.vue")) + list(project_path.glob("src/**/*.ts"))
    be_code_files = list(project_path.glob("src/**/*.java"))

    # 如果 Agent 没用工具写文件，尝试 fallback 解析 markdown
    if not fe_code_files and not be_code_files:
        print("  ⚠️ Agent 未通过工具写入文件，尝试 fallback 解析...")
        fe_files_written = writer.write_agent_output("FrontendCoder", fe_text)
        be_files_written = writer.write_agent_output("BackendCoder", be_text)
        fe_code_files = [Path(f) for f in fe_files_written]
        be_code_files = [Path(f) for f in be_files_written]
    else:
        # Agent 自主写入了部分文件，检查是否需要补充
        if not fe_code_files:
            print("  ⚠️ 前端 Agent 未写入文件，尝试 fallback...")
            fe_files_written = writer.write_agent_output("FrontendCoder", fe_text)
            fe_code_files = [Path(f) for f in fe_files_written]
        if not be_code_files:
            print("  ⚠️ 后端 Agent 未写入文件，尝试 fallback...")
            be_files_written = writer.write_agent_output("BackendCoder", be_text)
            be_code_files = [Path(f) for f in be_files_written]

    fe_files = [str(f.relative_to(project_path)) for f in fe_code_files if f.is_file()]
    be_files = [str(f.relative_to(project_path)) for f in be_code_files if f.is_file()]

    print(f"\n  ✅ 前后端并行完成！")
    print(f"  📁 前端文件: {len(fe_files)} 个")
    print(f"  📁 后端文件: {len(be_files)} 个")

    return {
        "frontend": fe_text,
        "backend": be_text,
        "frontend_files": fe_files,
        "backend_files": be_files,
    }


async def phase_validate(project_dir: str, writer: CodeWriter) -> dict:
    """Phase 3: 代码验证 — 基础检查 + 编译验证（V4 增强版）

    V4 增强：不仅检查 writer 追踪的文件，还扫描项目中所有代码文件
    """
    print("\n" + "=" * 60)
    print("✅ Phase 3: 代码验证")
    print("=" * 60)

    project_path = Path(project_dir)

    # V4: 扫描项目中所有代码文件（不只是 writer 追踪的）
    all_code_patterns = ["**/*.java", "**/*.vue", "**/*.ts", "**/*.xml", "**/*.yml",
                         "**/*.json", "**/*.html", "**/*.css", "**/*.sql"]
    all_code_files = []
    for pattern in all_code_patterns:
        all_code_files.extend(project_path.glob(pattern))
    # 排除 node_modules 和 target
    all_code_files = [f for f in all_code_files
                      if "node_modules" not in str(f) and "target" not in str(f)]

    valid_files = []
    total_lines = 0

    for f in all_code_files:
        if f.is_file() and f.stat().st_size > 0:
            valid_files.append(str(f))
            try:
                content = f.read_text(encoding="utf-8", errors="replace")
                total_lines += len(content.splitlines())
            except Exception:
                pass

    print(f"  📊 有效代码文件: {len(valid_files)}")
    print(f"  📊 总代码行数: {total_lines}")

    # 3b: 编译验证 — 分别追踪 Maven 和 npm 结果
    maven_result = None
    npm_result = None

    # 检测后端（Maven/Gradle）
    if (project_path / "pom.xml").exists():
        print("  🔨 检测到 Maven 项目，尝试编译...")
        result = run_command("mvn compile -q", cwd=project_dir, timeout=120)
        if result["returncode"] == 0:
            print("  ✅ Maven 编译成功！")
            maven_result = {"success": True, "errors": [], "tool": "maven"}
        else:
            errors = result["stderr"][-2000:] if result["stderr"] else result["stdout"][-2000:]
            if "mvn" in result["stderr"].lower() and "not found" in result["stderr"].lower():
                print("  ⚠️ 未检测到 mvn，跳过后端编译验证")
                maven_result = {"success": False, "errors": ["mvn not found"], "tool": "none"}
            else:
                print("  ❌ Maven 编译失败")
                maven_result = {"success": False, "errors": [errors], "tool": "maven"}

    # 检测前端（npm/vite）
    if (project_path / "package.json").exists():
        print("  🔨 检测到前端项目，尝试构建...")
        install_result = run_command("npm install", cwd=project_dir, timeout=120)
        if install_result["returncode"] == 0:
            build = run_command("npm run build", cwd=project_dir, timeout=60)
            if build["returncode"] == 0:
                print("  ✅ 前端构建成功！")
                npm_result = {"success": True, "errors": [], "tool": "npm"}
            else:
                errors = build["stderr"][-2000:] if build["stderr"] else build["stdout"][-2000:]
                print("  ❌ 前端构建失败")
                npm_result = {"success": False, "errors": [errors], "tool": "npm"}
        else:
            print("  ⚠️ npm install 失败，跳过前端构建")
            npm_result = {"success": False, "errors": ["npm install failed"], "tool": "none"}

    # 合并结果：只要有一个失败就是失败，错误列表合并
    all_errors = []
    all_success = True
    tools_used = []
    for r in [maven_result, npm_result]:
        if r is not None:
            all_errors.extend(r.get("errors", []))
            if not r["success"]:
                all_success = False
            if r.get("tool") and r["tool"] != "none":
                tools_used.append(r["tool"])

    build_result = {
        "success": all_success and (maven_result is not None or npm_result is not None),
        "errors": all_errors,
        "tool": "+".join(tools_used) if tools_used else "none",
    }

    return {
        "valid_files": valid_files,
        "total_files": len(all_code_files),
        "valid_count": len(valid_files),
        "total_lines": total_lines,
        "build": build_result,
    }


async def phase_validate_and_test(api_contract: str, code: dict, project_dir: str,
                                   writer: CodeWriter, ctx: "ProjectContext" = None) -> dict:
    """Phase 3: 编译 + 测试 + 审查 全并行（V5 合并）

    编译检查和测试/审查同时启动，一次并行拿到所有结果。
    测试/审查 Agent 使用 force_recreate=True 确保无对话历史污染。
    """
    print("\n" + "=" * 60)
    print("✅ Phase 3: 编译 + 测试 + 审查 ⚡ 全并行")
    print("=" * 60)

    contract_str = _format_contract(api_contract)

    # 编译检查
    compile_task = phase_validate(project_dir, writer)

    # API 测试 — Agent 自主启动后端再 curl
    api_task = get_agent("api_tester", force_recreate=True).run(
        task=f"""基于以下 API 契约，进行接口测试。

API 契约：
{contract_str}

项目目录：{project_dir}

工作流程：
1. 用 read_file 读取 {project_dir}/docs/api-contract.md 获取完整契约
2. 用 run_command("mvn spring-boot:run", cwd="{project_dir}", timeout=60) 尝试启动后端
3. 用 run_command("curl -s http://localhost:8080/actuator/health") 检查是否启动成功
4. 如果启动成功，对每个接口执行 curl 测试：
   - 正常请求（200 OK）
   - 参数缺失（400 Bad Request）
   - 资源不存在（404）
5. 如果启动失败，报告"后端启动失败，降级为契约格式验证"
6. 输出 JSON 格式报告：{{"total": N, "passed": N, "failed": N, "verdict": "PASS/FAIL", "details": [...]}}"""
    )

    # UI 测试
    ui_task = get_agent("ui_tester", force_recreate=True).run(
        task=f"""基于以下 API 契约，设计 E2E 测试用例。

API 契约：
{contract_str}

项目目录：{project_dir}

工作流程：
1. 用 read_file 读取 {project_dir}/docs/api-contract.md
2. 用 list_directory 查看前端文件结构
3. 设计覆盖核心流程的测试用例：列表、新增、编辑、删除、搜索
4. 输出 JSON 格式 E2E 测试报告"""
    )

    # 代码审查 — Agent 自主读文件（不截断）
    review_task = get_agent("reviewer", force_recreate=True).run(
        task=f"""请审查 {project_dir} 下的代码质量和安全性。

工作流程：
1. 用 list_directory 列出所有 .java 和 .vue 文件
2. 逐个用 read_file 读取完整文件内容
3. 用 search_in_file 搜索 "TODO", "FIXME", "eval", "password" 等关键模式
4. 按 L1(正确性)/L2(安全性)/L3(健壮性) 三个维度审查
5. 仅报告置信度 ≥80 的问题
6. 输出 JSON 格式审查报告：{{"issues": [...], "verdict": "PASS/FAIL"}}"""
    )

    # 四者并行执行！
    compile_result, api_result, ui_result, review_result = await asyncio.gather(
        compile_task, api_task, ui_task, review_task
    )

    api_text = _extract_result_text(api_result)
    ui_text = _extract_result_text(ui_result)
    review_text = _extract_result_text(review_result)

    # 写入报告文件
    writer.write_report("api_test", api_text)
    writer.write_report("ui_test", ui_text)
    writer.write_report("review", review_text)

    print("\n  ✅ 编译+测试+审查全并行完成！")

    return {
        "build": compile_result["build"],
        "valid_files": compile_result["valid_files"],
        "total_lines": compile_result["total_lines"],
        "api_test": api_text,
        "ui_test": ui_text,
        "review": review_text,
    }


async def phase_iterate(validation: dict, tests: dict, api_contract: str,
                        project_dir: str, writer: CodeWriter, ctx: "ProjectContext" = None,
                        max_rounds: int = 2) -> dict:
    """Phase 4: 闭环迭代修复（V5 重写）

    关键改进：
    - 前后端并行修复（asyncio.gather，不再 if/elif 只修一个）
    - 修复用全新 Agent 实例（force_recreate，防止对话污染）
    - 编译通过后重跑测试和审查（完整闭环）
    - 错误智能分类（前端/后端）
    """
    print("\n" + "=" * 60)
    print("🔄 Phase 4: 闭环迭代修复")
    print("=" * 60)

    # 检查是否需要修复
    fe_issues, be_issues = _classify_build_errors(validation, tests)
    total_issues = len(fe_issues) + len(be_issues)

    # 打印当前状态
    api_test = extract_json_from_text(tests.get("api_test", "")) if tests else None
    ui_test = extract_json_from_text(tests.get("ui_test", "")) if tests else None
    review = extract_json_from_text(tests.get("review", "")) if tests else None
    api_verdict = api_test.get("verdict", "N/A") if api_test else "N/A"
    ui_verdict = ui_test.get("verdict", "N/A") if ui_test else "N/A"
    review_verdict = review.get("verdict", "N/A") if review else "N/A"

    print(f"  📊 编译: {'✅ 通过' if validation and validation.get('build', {}).get('success') else '❌ 失败'}")
    print(f"  📊 API 测试: {api_verdict}")
    print(f"  📊 UI 测试: {ui_verdict}")
    print(f"  📊 代码审查: {review_verdict}")
    print(f"  📋 前端问题: {len(fe_issues)} 个 | 后端问题: {len(be_issues)} 个")

    if not fe_issues and not be_issues:
        print("  ✅ 所有检查通过，无需修复")
        return {"rounds": 0, "fixed": True, "issues_found": 0}

    # 迭代修复
    for round_num in range(1, max_rounds + 1):
        print(f"\n  🔄 修复轮次 {round_num}/{max_rounds}")

        # 前后端并行修复（全新 Agent 实例）
        tasks = []
        if fe_issues:
            fe_agent = get_agent("frontend_coder", force_recreate=True)
            tasks.append(fe_agent.run(task=_build_fix_prompt(fe_issues, project_dir, "frontend")))
            print(f"    🔧 前端修复中... ({len(fe_issues)} 个问题)")
        if be_issues:
            be_agent = get_agent("backend_coder", force_recreate=True)
            tasks.append(be_agent.run(task=_build_fix_prompt(be_issues, project_dir, "backend")))
            print(f"    🔧 后端修复中... ({len(be_issues)} 个问题)")

        if not tasks:
            return {"rounds": round_num - 1, "fixed": True, "issues_found": total_issues}

        await asyncio.gather(*tasks)

        # 重新编译验证
        print("  🔨 重新编译验证...")
        val_result = await phase_validate(project_dir, writer)
        validation = val_result

        if not validation.get("build", {}).get("success"):
            print(f"  ❌ 编译仍然失败，继续修复...")
            # 重新分类错误（基于新的编译结果）
            fe_issues, be_issues = _classify_build_errors(validation, tests)
            continue

        # 编译通过后重跑测试和审查（完整闭环）
        print("  🧪 编译通过，重跑测试和审查...")
        contract_str = _format_contract(api_contract)

        api_task = get_agent("api_tester", force_recreate=True).run(
            task=f"""基于以下 API 契约，进行接口测试。

API 契约：
{contract_str}

项目目录：{project_dir}

工作流程：
1. 用 read_file 读取 {project_dir}/docs/api-contract.md
2. 尝试用 run_command 启动后端并 curl 测试
3. 如果后端无法启动，降级为契约格式验证
4. 输出 JSON 格式报告"""
        )
        ui_task = get_agent("ui_tester", force_recreate=True).run(
            task=f"""基于 API 契约设计 E2E 测试用例。

API 契约：
{contract_str}

项目目录：{project_dir}

用 read_file 读取契约，list_directory 查看前端文件，设计测试用例。输出 JSON 报告。"""
        )
        review_task = get_agent("reviewer", force_recreate=True).run(
            task=f"""请审查 {project_dir} 下的代码质量。

用 list_directory 列出文件，read_file 读取完整内容，按 L1/L2/L3 维度审查。
仅报告置信度 ≥80 的问题。输出 JSON 报告。"""
        )

        api_r, ui_r, review_r = await asyncio.gather(api_task, ui_task, review_task)
        tests = {
            "api_test": _extract_result_text(api_r),
            "ui_test": _extract_result_text(ui_r),
            "review": _extract_result_text(review_r),
        }

        # 写入更新后的报告
        writer.write_report("api_test", tests["api_test"])
        writer.write_report("ui_test", tests["ui_test"])
        writer.write_report("review", tests["review"])

        # 检查是否全部通过
        if _all_pass(validation, tests):
            print(f"  ✅ 修复成功（第 {round_num} 轮），所有检查通过")
            return {"rounds": round_num, "fixed": True, "issues_found": total_issues}

        # 还有失败，重新分类问题
        fe_issues, be_issues = _classify_build_errors(validation, tests)
        print(f"  ⚠️ 仍有残留问题：前端 {len(fe_issues)} 个 | 后端 {len(be_issues)} 个")

    print(f"  ⚠️ 达到最大修复轮次 ({max_rounds})")
    return {"rounds": max_rounds, "fixed": False, "issues_found": total_issues}


async def phase_commit(project_dir: str, requirement: str, files: list[str]) -> str:
    """Phase 5: Git 提交

    V4 增强：除了 writer 追踪的文件，还扫描项目中 Agent 通过 tools 直接写入的文件。
    使用 git add . 确保所有代码文件都被提交。
    """
    print("\n" + "=" * 60)
    print("📦 Phase 5: Git 提交")
    print("=" * 60)

    # V4: 使用 git add . 一次性添加所有文件（排除 .git 和 target/node_modules）
    # 先确保 .gitignore 存在
    gitignore_path = Path(project_dir) / ".gitignore"
    if not gitignore_path.exists():
        gitignore_content = """target/
node_modules/
dist/
*.class
*.jar
*.log
.env
"""
        gitignore_path.write_text(gitignore_content, encoding="utf-8")

    # git add 所有文件
    add_result = run_command("git add .", cwd=project_dir, timeout=30)
    if add_result["returncode"] != 0:
        print(f"  ⚠️ git add 失败: {add_result['stderr']}")
        return ""

    # 统计变更
    status_result = run_command("git diff --cached --stat", cwd=project_dir, timeout=10)
    if status_result["stdout"]:
        print(f"  📋 变更文件:\n{status_result['stdout'][:500]}")

    # 生成 commit message
    # 截取需求前 50 个字符作为摘要
    summary = requirement[:50].replace('"', '\\"')
    commit_msg = f"feat: {summary}"

    # 提交
    result = run_command(f'git commit -m "{commit_msg}"', cwd=project_dir, timeout=30)
    if result["returncode"] == 0:
        # 提取 commit hash
        log_result = run_command("git log -1 --format=%H", cwd=project_dir, timeout=5)
        commit_hash = log_result["stdout"].strip()
        print(f"  ✅ 提交成功: {commit_hash[:8]}")
        print(f"  📝 提交信息: {commit_msg}")
        return commit_hash
    else:
        print(f"  ⚠️ 提交失败: {result['stderr']}")
        return ""


async def phase_report(project_dir: str, requirement: str, plan: dict, code: dict,
                       tests: dict, iterate_result: dict, commit_hash: str,
                       elapsed: float, writer: CodeWriter) -> str:
    """Phase 5.5: 生成开发报告

    生成最终的开发报告 docs/dev-report.md
    """
    print("\n" + "=" * 60)
    print("📝 Phase 5.5: 生成开发报告")
    print("=" * 60)

    # 解析测试 verdict（支持 JSON 和纯文本两种格式）
    api_test_raw = tests.get("api_test", "")
    ui_test_raw = tests.get("ui_test", "")
    review_raw = tests.get("review", "")

    api_test = extract_json_from_text(api_test_raw)
    ui_test = extract_json_from_text(ui_test_raw)
    review = extract_json_from_text(review_raw)

    def _verdict(parsed_json: dict | None, raw_text: str) -> str:
        """从 JSON 或纯文本中提取 verdict"""
        if parsed_json:
            return parsed_json.get("verdict", "N/A")
        # Fallback: 从纯文本中检测 PASS/FAIL
        text_upper = raw_text.upper()
        if "PASS" in text_upper and "FAIL" not in text_upper:
            return "PASS"
        if "FAIL" in text_upper:
            return "FAIL"
        if "⚠️" in raw_text or "ERROR" in text_upper or "启动失败" in raw_text:
            return "SKIP"
        return "N/A"

    api_verdict = _verdict(api_test, api_test_raw)
    ui_verdict = _verdict(ui_test, ui_test_raw)
    review_verdict = _verdict(review, review_raw)

    # 格式化文件列表
    written_files = writer.get_written_files()
    # 同时统计磁盘上的实际代码文件
    project_path = Path(project_dir) if project_dir else None
    actual_code_files = []
    if project_path and project_path.exists():
        for ext in ['*.java', '*.vue', '*.ts', '*.tsx', '*.js', '*.jsx', '*.xml', '*.yml', '*.sql']:
            actual_code_files.extend(str(f.relative_to(project_path)) for f in project_path.rglob(ext)
                                     if 'node_modules' not in str(f) and 'target' not in str(f) and '.git' not in str(f))

    file_list = "\n".join(f"- `{f}`" for f in written_files) if written_files else "无"

    # 统计实际文件数（优先用磁盘扫描，更准确）
    fe_count = len(code.get('frontend_files', []))
    be_count = len(code.get('backend_files', []))
    if fe_count == 0 and be_count == 0 and actual_code_files:
        # code dict 为空但磁盘有文件 → Agent 通过工具直接写入了
        fe_count = sum(1 for f in actual_code_files if f.endswith(('.vue', '.ts', '.tsx', '.js', '.jsx')))
        be_count = sum(1 for f in actual_code_files if f.endswith(('.java', '.xml', '.yml', '.sql')))

    # 生成报告内容（去掉标题和需求摘要）
    report = f"""## 执行摘要
- 引擎: DevEngine V8 (AutoGen 0.10)
- 耗时: {elapsed:.1f} 秒
- Commit: {commit_hash[:8] if commit_hash else "无"}

## API 契约
- 接口数: {len(plan.get('api_contract', {}).get('endpoints', [])) if isinstance(plan.get('api_contract'), dict) else 0}
- 数据模型: {len(plan.get('api_contract', {}).get('models', [])) if isinstance(plan.get('api_contract'), dict) else 0}

## 代码输出
- 前端文件: {fe_count}
- 后端文件: {be_count}

## 测试结果
- API 测试: {api_verdict}
- UI 测试: {ui_verdict}
- 代码审查: {review_verdict}

## 迭代修复
- 修复轮次: {iterate_result.get('rounds', 0)}
- 是否修复成功: {'是' if iterate_result.get('fixed') else '否'}
- 发现问题数: {iterate_result.get('issues_found', 0)}

## 文件列表
{file_list}
"""

    # 写入报告
    writer.write_report("dev-report", report)

    return report


# ============================================================
# 4. 主工作流
# ============================================================

# Agent 实时状态文件
_AGENT_STATUS_FILE = Path(__file__).parent / "agent_status.json"


def _set_agent_status(agent_key: str, action: str):
    """写入单个 Agent 的当前动作到状态文件"""
    try:
        status = {}
        if _AGENT_STATUS_FILE.exists():
            status = json.loads(_AGENT_STATUS_FILE.read_text(encoding="utf-8"))
        status[agent_key] = {"status": "working" if action else "idle", "action": action}
        _AGENT_STATUS_FILE.write_text(json.dumps(status, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def _clear_all_agent_status():
    """清空所有 Agent 状态"""
    try:
        _AGENT_STATUS_FILE.write_text("{}", encoding="utf-8")
    except Exception:
        pass


async def run_dev(requirement: str, project_dir: Optional[str] = None,
                  agent_factory=None) -> dict:
    """执行一次完整的 AutoGen 多 Agent 并行开发流程

    V7: 支持 agent_factory 参数（TaskRunner 注入独立 Agent 缓存）。
    通过 ContextVar 实现，Phase 函数无需修改。
    """
    start = datetime.now()

    # 重置全局 Token 用量累加器
    _session_usage["prompt_tokens"] = 0
    _session_usage["completion_tokens"] = 0
    _session_usage["calls"] = 0

    # V7: 设置 Agent 工厂到 ContextVar（asyncio 协程隔离）
    factory_token = None
    if agent_factory:
        factory_token = _agent_factory_var.set(agent_factory)

    # 确定项目目录
    if not project_dir:
        task_name = requirement[:20].replace(" ", "_")
        project_dir = f"D:/code/DevEngine/output/{task_name}"

    # 打印 Banner
    print(f"""
╔══════════════════════════════════════════════════════════════╗
║     DevEngine V8 — AutoGen 多 Agent ⚡ 并行开发引擎          ║
╚══════════════════════════════════════════════════════════════╝
  需求：{requirement[:80]}
  项目：{project_dir}
  时间：{start.strftime('%Y-%m-%d %H:%M:%S')}
  引擎：AutoGen 0.10 (AgentChat) + asyncio.gather 并行
  版本：V8 (项目感知 + 增量开发 + 多任务并行 + Web 界面)
""")

    # 预创建所有 Agent
    agents = create_all_agents()

    # 初始化代码写入器
    writer = CodeWriter(project_dir)

    # Phase 0: 项目上下文采集（V6：返回 ProjectContext）
    _set_agent_status("planner", "项目上下文采集")
    ctx = await phase_env_check(project_dir)

    # Phase 1: 规划（V6：传入项目上下文）
    _set_agent_status("planner", "需求分析 + API 契约设计")
    plan = await phase_plan(requirement, writer, ctx)
    api_contract = plan.get("api_contract", "")
    _set_agent_status("planner", "")

    # Phase 2: 骨架 + 编码（V6：智能跳过已有骨架，增量开发）
    _set_agent_status("scaffold", "生成项目骨架")
    scaffold_files = await phase_scaffold(requirement, writer, ctx)
    _set_agent_status("scaffold", "")

    _set_agent_status("backend_coder", "Spring Boot 后端开发")
    _set_agent_status("frontend_coder", "Vue 3 前端开发")
    code = await phase_code_parallel(api_contract, requirement, writer, ctx)
    _set_agent_status("backend_coder", "")
    _set_agent_status("frontend_coder", "")

    # Phase 3: 全并行验证（编译 + 测试 + 审查）
    _set_agent_status("api_tester", "API 接口测试")
    _set_agent_status("ui_tester", "UI 端到端测试")
    _set_agent_status("reviewer", "代码质量审查")
    validation = await phase_validate_and_test(api_contract, code, project_dir, writer, ctx)

    # 从 validation 中提取 tests（phase_validate_and_test 返回统一结果）
    tests = {
        "api_test": validation.get("api_test", ""),
        "ui_test": validation.get("ui_test", ""),
        "review": validation.get("review", ""),
    }

    # Phase 4: 闭环修复
    iterate_result = await phase_iterate(validation, tests, api_contract, project_dir, writer, ctx)

    # Phase 5: 提交 + 报告
    _set_agent_status("planner", "Git 提交 + 开发报告")
    written_files = writer.get_written_files()
    commit_hash = await phase_commit(project_dir, requirement, written_files)
    elapsed = (datetime.now() - start).total_seconds()
    dev_report = await phase_report(project_dir, requirement, plan, code, tests,
                                    iterate_result, commit_hash, elapsed, writer)

    # V6: 文件变更统计
    change_stats = _count_file_changes(project_dir)
    new_count = len(change_stats["new"])
    modified_count = len(change_stats["modified"])

    # 输出总结
    _clear_all_agent_status()

    # Token 用量统计并写入 costs.json（从全局累加器读取）
    try:
        total_usage = dict(_session_usage)
        if total_usage["calls"] > 0:
            costs_file = Path(__file__).parent / "costs.json"
            costs = {}
            if costs_file.exists():
                try:
                    costs = json.loads(costs_file.read_text(encoding="utf-8"))
                except Exception:
                    pass
            task_key = f"task_{start.strftime('%Y%m%d_%H%M%S')}"
            costs[task_key] = {
                "multi-model": total_usage,
            }
            costs_file.write_text(json.dumps(costs, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"  📊 Token 用量: {total_usage['prompt_tokens']:,} prompt + {total_usage['completion_tokens']:,} completion ({total_usage['calls']} calls)")
    except Exception as e:
        print(f"  ⚠️ Token 统计失败: {e}")

    print(f"\n{'='*60}")
    print(f"✅ 开发完成！总耗时: {elapsed:.1f} 秒")
    print(f"{'='*60}")

    if ctx.is_new_project:
        project_mode = "🆕 新建项目"
    else:
        project_mode = f"📂 增量开发: +{new_count} 新文件, ~{modified_count} 修改文件"

    print(f"""
  📊 执行摘要:
  ├─ 模式:             {project_mode}
  ├─ Phase 0 (上下文):  ✅ {'新项目' if ctx.is_new_project else f'{', '.join(ctx.tech_stack)}, {ctx.file_count} 个文件'}
  ├─ Phase 1 (规划):   ✅ Planner 完成
  ├─ Phase 2 (编码):   ✅ {"骨架跳过 + " if not scaffold_files else "骨架生成 + "}Frontend + Backend 并行
  ├─ Phase 3 (验证):   {"✅ 编译+测试+审查通过" if _all_pass(validation, tests) else "⚠️ 部分检查失败"}
  ├─ Phase 4 (修复):   {"✅ " + str(iterate_result['rounds']) + " 轮修复" if iterate_result.get('fixed') else "⏭️ 无需修复" if iterate_result.get('rounds', 0) == 0 else "⚠️ 修复未完全通过"}
  ├─ Phase 5 (提交):   ✅ Git commit {commit_hash[:8] if commit_hash else "跳过"}
  └─ 报告:            ✅ 开发报告已生成

  📁 写入文件: {len(written_files)} 个
  📊 代码行数: {validation.get('total_lines', 0)} 行
""")

    return {
        "engine": "AutoGen 0.10",
        "version": "V8",
        "mode": "项目感知 + 增量开发 + 闭环修复 + Agent 状态隔离",
        "agents_used": list(agents.keys()),
        "requirement": requirement,
        "project_dir": project_dir,
        "project_context": {
            "is_new": ctx.is_new_project,
            "tech_stack": ctx.tech_stack,
            "file_count": ctx.file_count,
        },
        "plan": plan,
        "scaffold_files": scaffold_files,
        "code": code,
        "validation": validation,
        "tests": tests,
        "iterate": iterate_result,
        "commit_hash": commit_hash,
        "written_files": written_files,
        "change_stats": change_stats,
        "elapsed_seconds": elapsed,
        "timestamp": datetime.now().isoformat(),
    }

    # V7: 清理 ContextVar
    if factory_token:
        _agent_factory_var.reset(factory_token)

    return result


# ============================================================
# 5. 24/7 守护进程
# ============================================================

TASKS_FILE = Path(__file__).parent / "tasks.json"


def load_tasks() -> list:
    """从 tasks.json 加载任务队列"""
    if not TASKS_FILE.exists():
        return []
    with open(TASKS_FILE, "r", encoding="utf-8") as f:
        data = json.load(f)
    return data.get("tasks", [])


def save_tasks(tasks: list) -> None:
    """保存任务队列到 tasks.json"""
    with open(TASKS_FILE, "w", encoding="utf-8") as f:
        json.dump({"tasks": tasks}, f, ensure_ascii=False, indent=2)


async def run_daemon(max_concurrent: int = 2):
    """V7 守护进程 — 基于 Scheduler 的多任务并行"""
    from scheduler import TaskScheduler, next_task_by_priority

    scheduler = TaskScheduler(max_concurrent=max_concurrent)

    print(f"""
╔══════════════════════════════════════════════════════════════╗
║       DevEngine V7 — AutoGen 多 Agent 开发引擎 (多任务并行)    ║
╚══════════════════════════════════════════════════════════════╝
  启动时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}
  引擎: AutoGen 0.10 + asyncio
  最大并发: {max_concurrent}
  任务文件: {TASKS_FILE}
""")

    # 预热：预创建所有 Agent（全局缓存，单任务 CLI 模式用）
    create_all_agents()

    while True:
        try:
            tasks = load_tasks()

            # V7: 按优先级提交新任务
            for t in tasks:
                if t.get("status") == "pending" and t["id"] not in scheduler.runners:
                    if scheduler.available_slots > 0:
                        t["status"] = "processing"
                        t["started_at"] = datetime.now().isoformat()
                        save_tasks(tasks)
                        priority = t.get("priority", 0)
                        print(f"\n📋 提交任务: {t['name']} (优先级={priority})")
                        await scheduler.submit(
                            t["id"],
                            t["description"],
                            t.get("project_dir", ""),
                            priority,
                        )

            # V7: 同步完成状态回 tasks.json
            changed = False
            for t in tasks:
                runner = scheduler.runners.get(t["id"])
                if runner and runner.status in ("done", "failed", "cancelled"):
                    old_status = t.get("status")
                    if old_status != runner.status:
                        t["status"] = runner.status
                        t["completed_at"] = runner.completed_at
                        t["elapsed_seconds"] = runner.elapsed
                        if runner.error:
                            t["error"] = runner.error
                        # 任务结束（无论成功/失败）都清理 Agent 状态
                        _clear_all_agent_status()
                        if runner.result:
                            t["result_summary"] = {
                                "plan": bool(runner.result.get("plan")),
                                "code_fe": bool(runner.result.get("code", {}).get("frontend")),
                                "code_be": bool(runner.result.get("code", {}).get("backend")),
                                "commit": bool(runner.result.get("commit_hash")),
                            }
                        changed = True
                        icon = "✅" if runner.status == "done" else "❌"
                        print(f"  {icon} 任务完成: {t.get('name', t['id'])} ({runner.elapsed:.1f}s)")
            if changed:
                save_tasks(tasks)

            # V7: 状态面板
            summary = scheduler.get_summary()
            print(f"\r⏳ {datetime.now().strftime('%H:%M:%S')} "
                  f"并发: {summary['running']}/{summary['max_concurrent']} | "
                  f"完成: {summary['done']} | "
                  f"失败: {summary['failed']} | "
                  f"等待: {sum(1 for t in tasks if t.get('status') == 'pending')}",
                  end="", flush=True)

            await asyncio.sleep(10)

        except KeyboardInterrupt:
            print("\n\n🛑 安全退出 DevEngine...")
            break
        except Exception as e:
            print(f"\n⚠️ 异常: {type(e).__name__}: {e}")
            import traceback
            traceback.print_exc()
            await asyncio.sleep(30)


# ============================================================
# 6. CLI 入口
# ============================================================

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("""
DevEngine V8 — AutoGen 多 Agent 并行开发引擎 (Web 界面)

用法:
  python autogen_engine.py serve                                  一键启动（API + 守护进程）
  python autogen_engine.py api                                    仅启动 FastAPI 后端
  python autogen_engine.py start [--concurrent N]                 启动 24/7 守护进程（多任务并行）
  python autogen_engine.py run <requirement> [--project DIR]      单次执行开发流程
  python autogen_engine.py submit <name> <desc> [--project DIR] [--priority N]  提交新任务
  python autogen_engine.py list                                   查看任务队列
  python autogen_engine.py status                                 任务状态面板
  python autogen_engine.py agents                                 显示已配置的 Agent

示例:
  python autogen_engine.py serve                                  # 一键启动
  python autogen_engine.py run "开发一个用户CRUD模块" --project D:/code/TestUserCRUD
  python autogen_engine.py submit "紧急修复" "修复登录bug" --priority 10 --project D:/code/hotfix
        """)
        sys.exit(1)

    cmd = sys.argv[1]

    if cmd == "start":
        # 解析 --concurrent 参数
        max_concurrent = 2
        if "--concurrent" in sys.argv:
            idx = sys.argv.index("--concurrent")
            if idx + 1 < len(sys.argv):
                max_concurrent = int(sys.argv[idx + 1])
        asyncio.run(run_daemon(max_concurrent=max_concurrent))

    elif cmd == "run":
        if len(sys.argv) < 3:
            print("❌ 用法: python autogen_engine.py run <requirement> [--project DIR]")
            sys.exit(1)

        requirement = sys.argv[2]
        project_dir = None

        # 解析 --project 参数
        if "--project" in sys.argv:
            idx = sys.argv.index("--project")
            if idx + 1 < len(sys.argv):
                project_dir = sys.argv[idx + 1]

        result = asyncio.run(run_dev(requirement, project_dir))
        print(json.dumps(result, ensure_ascii=False, indent=2)[:3000])

    elif cmd == "submit":
        if len(sys.argv) < 4:
            print("❌ 用法: python autogen_engine.py submit <name> <description> [--project DIR] [--priority N]")
            sys.exit(1)

        name = sys.argv[2]
        description = sys.argv[3]
        project_dir = None
        priority = 0

        # 解析 --project 参数
        if "--project" in sys.argv:
            idx = sys.argv.index("--project")
            if idx + 1 < len(sys.argv):
                project_dir = sys.argv[idx + 1]

        # V7: 解析 --priority 参数
        if "--priority" in sys.argv:
            idx = sys.argv.index("--priority")
            if idx + 1 < len(sys.argv):
                priority = int(sys.argv[idx + 1])

        tasks = load_tasks()
        new_task = {
            "id": f"task_{datetime.now().strftime('%Y%m%d_%H%M%S')}",
            "name": name,
            "description": description,
            "status": "pending",
            "priority": priority,
            "created_at": datetime.now().isoformat(),
        }
        if project_dir:
            new_task["project_dir"] = project_dir

        tasks.append(new_task)
        save_tasks(tasks)
        print(f"📤 任务已提交: {new_task['name']}")
        print(f"   ID: {new_task['id']}")
        print(f"   描述: {new_task['description'][:60]}...")
        print(f"   优先级: {priority}")
        if project_dir:
            print(f"   项目目录: {project_dir}")

    elif cmd == "list":
        tasks = load_tasks()
        if not tasks:
            print("📭 任务队列为空")
        else:
            print(f"\n📋 共 {len(tasks)} 个任务:")
            print("-" * 75)
            print(f"  {'状态':<4} {'名称':<20} {'优先级':<6} {'耗时':<8} {'项目':<20}")
            print("-" * 75)
            icons = {"pending": "⏳", "processing": "🔄", "done": "✅", "failed": "❌"}
            for t in tasks:
                icon = icons.get(t.get("status", ""), "?")
                name = t.get('name', '')[:18]
                prio = str(t.get("priority", 0))
                elapsed = t.get("elapsed_seconds", "")
                elapsed_str = f"{elapsed:.1f}s" if elapsed else "--"
                proj = (t.get("project_dir") or "")[-20:]
                print(f"  {icon}  {name:<20} P={prio:<4} {elapsed_str:<8} {proj}")
        print()

    elif cmd == "status":
        # V7: 任务状态面板
        tasks = load_tasks()
        slot = _get_time_slot()
        slot_labels = {
            "mimo_off_peak": "🌙 MiMo非高峰 0.8x",
            "glm_promo":     "☀️ GLM非高峰 1x",
            "glm_peak":      "🔥 GLM高峰 避开!",
        }

        status_counts = {}
        for t in tasks:
            s = t.get("status", "unknown")
            status_counts[s] = status_counts.get(s, 0) + 1

        running = status_counts.get("processing", 0)
        waiting = status_counts.get("pending", 0)
        done = status_counts.get("done", 0)
        failed = status_counts.get("failed", 0)

        print(f"""
╔══════════════════════════════════════════════════╗
║     DevEngine V7 — 任务状态面板                    ║
╠══════════════════════════════════════════════════╣
║  时段: {slot_labels.get(slot, slot):<38}║
║  运行: {running} | 等待: {waiting} | 完成: {done} | 失败: {failed}{' ' * max(0, 16 - len(str(running)) - len(str(waiting)) - len(str(done)) - len(str(failed)))}║
╠──────────────────────────────────────────────────╣""")

        icons = {"pending": "⏳", "processing": "🔄", "done": "✅", "failed": "❌"}
        for t in tasks[:10]:  # 最多显示 10 条
            icon = icons.get(t.get("status", ""), "?")
            name = t.get("name", t.get("id", ""))[:20]
            elapsed = t.get("elapsed_seconds")
            elapsed_str = f"{elapsed:.0f}s" if elapsed else "--"
            proj = (t.get("project_dir") or "")[:25]
            prio = t.get("priority", 0)
            print(f"║  {icon} {name:<20} P={prio:<2} {elapsed_str:<6} {proj:<25}║")

        if len(tasks) > 10:
            print(f"║  ... 还有 {len(tasks) - 10} 个任务{' ' * 33}║")
        print(f"╚══════════════════════════════════════════════════╝")

    elif cmd == "api":
        # V8: 启动 FastAPI 后端
        import uvicorn
        print("🌐 启动 FastAPI 后端 (http://localhost:8000) ...")
        uvicorn.run("server.app:app", host="0.0.0.0", port=8000, reload=True)

    elif cmd == "serve":
        # V8: 一键启动（后端 + 引擎守护）
        import uvicorn
        print("🌐 启动 DevEngine V8 (API + 守护进程) ...")
        print("   API: http://localhost:8000")
        print("   前端: cd web && npm run dev (http://localhost:5173)")
        # 在后台线程启动守护进程
        import threading
        daemon_thread = threading.Thread(
            target=lambda: asyncio.run(run_daemon(max_concurrent=2)),
            daemon=True,
        )
        daemon_thread.start()
        uvicorn.run("server.app:app", host="0.0.0.0", port=8000, reload=False)

    elif cmd == "agents":
        slot = _get_time_slot()
        slot_labels = {
            "mimo_off_peak": "MiMo非高峰 00-08",
            "glm_promo":     "GLM非高峰 08-14,18-24",
            "glm_peak":      "GLM高峰 14-18",
        }
        print(f"\n🤖 已配置的 AutoGen Agents [当前: {slot_labels.get(slot, slot)}]")
        print("=" * 105)
        print(f"  {'Agent':<16} │ {'00-08 MiMo非高峰':<20} │ {'08-14/18-24 GLM1x':<20} │ {'14-18 GLM高峰':<20} │ 说明")
        print("-" * 105)
        for key, cfg in AGENT_CONFIG.items():
            s1 = cfg["providers"]["mimo_off_peak"]
            s2 = cfg["providers"]["glm_promo"]
            s3 = cfg["providers"]["glm_peak"]
            def _fmt(r):
                p = PROVIDERS.get(r["provider_id"])
                return f"{p.name[:4]}/{r['model']}" if p else r["provider_id"]
            c1 = "►" if slot == "mimo_off_peak" else " "
            c2 = "►" if slot == "glm_promo" else " "
            c3 = "►" if slot == "glm_peak" else " "
            print(f"  {cfg['name']:<16} │{c1}{_fmt(s1):<19} │{c2}{_fmt(s2):<19} │{c3}{_fmt(s3):<19} │ {cfg['description']}")
        print(f"\n  ► = 当前激活时段")
        print(f"  GLM-5.1: 非高峰1x(限时至6月底), 高峰3x(避开!)")
        print(f"  GLM-4.7 / GLM-4.5-Air: 始终1x")
        print()

    else:
        print(f"❌ 未知命令: {cmd}")
        print("   运行 python autogen_engine.py 查看帮助")
        sys.exit(1)
