"""
Agent 状态 API — 返回 7 个 Agent 的当前配置 + 活跃状态
"""

import json
import logging
import sys
from pathlib import Path
from datetime import datetime

logger = logging.getLogger(__name__)

from fastapi import APIRouter

_project_root = str(Path(__file__).parent.parent.parent)
if _project_root not in sys.path:
    sys.path.insert(0, _project_root)

router = APIRouter()

AGENTS_DIR = Path(_project_root) / "agents"
STATUS_FILE = Path(_project_root) / "agent_status.json"

# Agent → Phase 映射（根据引擎 run_dev 流程推断）
AGENT_PHASE_MAP = {
    "planner":        ["Phase 1: 需求分析"],
    "scaffold":       ["Phase 1.5: 骨架生成"],
    "backend_coder":  ["Phase 2: 后端开发", "Phase 4: 后端修复"],
    "frontend_coder": ["Phase 2: 前端开发", "Phase 4: 前端修复"],
    "api_tester":     ["Phase 3: API 测试", "Phase 4: 重测"],
    "ui_tester":      ["Phase 3: UI 测试", "Phase 4: 重测"],
    "reviewer":       ["Phase 3: 代码审查", "Phase 4: 重审"],
}


def _get_time_slot() -> str:
    """当前时段"""
    h = datetime.now().hour
    if 0 <= h < 8:
        return "mimo_off_peak"
    elif 14 <= h < 18:
        return "glm_peak"
    else:
        return "glm_promo"


def _load_agent_configs() -> list:
    """从 agents/ 目录加载所有 Agent 配置"""
    agents = []
    if not AGENTS_DIR.exists():
        return agents

    # 读取实时状态
    live_status = {}
    if STATUS_FILE.exists():
        try:
            live_status = json.loads(STATUS_FILE.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as e:
            logger.debug("读取 agent_status.json 失败: %s", e)

    for agent_dir in sorted(AGENTS_DIR.iterdir()):
        if not agent_dir.is_dir():
            continue
        yaml_path = agent_dir / "agent.yaml"
        if not yaml_path.exists():
            continue
        try:
            import yaml
            with open(yaml_path, "r", encoding="utf-8") as f:
                cfg = yaml.safe_load(f)
            slot = _get_time_slot()
            provider_cfg = cfg.get("providers", {}).get(slot, {})
            model = provider_cfg.get("model", "unknown")
            provider_id = provider_cfg.get("provider_id", "unknown")
            key = agent_dir.name

            # 活跃状态
            agent_live = live_status.get(key, {})
            status = agent_live.get("status", "idle")
            current_action = agent_live.get("action", "")
            phases = AGENT_PHASE_MAP.get(key, [])

            agents.append({
                "key": key,
                "name": cfg.get("name", agent_dir.name),
                "description": cfg.get("description", ""),
                "model": model,
                "provider": provider_id,
                "tools": cfg.get("tools", []),
                "active_slot": slot,
                "status": status,
                "current_action": current_action,
                "phases": phases,
            })
        except Exception as e:
            logger.debug("解析 Agent 配置 %s 失败: %s", agent_dir.name, e)
    return agents


@router.get("")
async def list_agents():
    """返回所有 Agent 配置 + 实时状态"""
    return _load_agent_configs()
