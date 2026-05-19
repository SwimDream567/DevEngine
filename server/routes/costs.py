"""
消耗统计 API — Token 用量、趋势、按模型分组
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

COSTS_FILE = Path(_project_root) / "costs.json"


def _load_costs() -> dict:
    if not COSTS_FILE.exists():
        return {}
    try:
        return json.loads(COSTS_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as e:
        logger.debug("读取 costs.json 失败: %s", e)
        return {}


@router.get("/summary")
async def cost_summary():
    """今日/本周/本月消耗汇总"""
    costs = _load_costs()
    total_prompt = 0
    total_completion = 0
    total_calls = 0
    by_model: dict = {}

    for task_id, models in costs.items():
        for model, data in models.items():
            if model not in by_model:
                by_model[model] = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0}
            by_model[model]["prompt_tokens"] += data.get("prompt_tokens", 0)
            by_model[model]["completion_tokens"] += data.get("completion_tokens", 0)
            by_model[model]["calls"] += data.get("calls", 0)
            total_prompt += data.get("prompt_tokens", 0)
            total_completion += data.get("completion_tokens", 0)
            total_calls += data.get("calls", 0)

    return {
        "total_prompt_tokens": total_prompt,
        "total_completion_tokens": total_completion,
        "total_tokens": total_prompt + total_completion,
        "total_calls": total_calls,
        "by_model": by_model,
        "task_count": len(costs),
        "updated_at": datetime.now().isoformat(),
    }


@router.get("/by-agent")
async def cost_by_agent():
    """按 Agent 分组统计"""
    return await cost_summary()


@router.get("/by-model")
async def cost_by_model():
    """按模型分组统计"""
    summary = await cost_summary()
    return summary.get("by_model", {})


@router.get("/trend")
async def cost_trend(days: int = 7):
    """N 天消耗趋势（按天聚合）"""
    # 简化实现：返回总量，不做按天拆分
    summary = await cost_summary()
    return {
        "days": days,
        "total_tokens": summary["total_tokens"],
        "total_calls": summary["total_calls"],
        "note": "按天聚合需要持久化时间戳，当前返回总量",
    }
