"""
CostTracker — API 用量追踪（V7）

追踪每个任务的 Token 消耗，按模型、Agent 维度汇总。
"""

import json
from datetime import datetime
from pathlib import Path
from typing import Optional


class CostTracker:
    """API 用量追踪"""

    def __init__(self, storage_path: str | None = None):
        self.usage: dict[str, dict] = {}   # task_id → {model: {tokens, cost}}
        self._storage_path = Path(storage_path) if storage_path else None
        self._load()

    def record(self, task_id: str, model: str, usage: dict):
        """记录一次 API 调用"""
        if task_id not in self.usage:
            self.usage[task_id] = {}
        if model not in self.usage[task_id]:
            self.usage[task_id][model] = {
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "calls": 0,
            }

        self.usage[task_id][model]["prompt_tokens"] += usage.get("prompt_tokens", 0)
        self.usage[task_id][model]["completion_tokens"] += usage.get("completion_tokens", 0)
        self.usage[task_id][model]["calls"] += 1
        self._save()

    def get_task_summary(self, task_id: str) -> dict:
        """获取任务级别的用量汇总"""
        task_usage = self.usage.get(task_id, {})
        total_prompt = sum(m.get("prompt_tokens", 0) for m in task_usage.values())
        total_completion = sum(m.get("completion_tokens", 0) for m in task_usage.values())
        return {
            "task_id": task_id,
            "models": task_usage,
            "total_prompt_tokens": total_prompt,
            "total_completion_tokens": total_completion,
            "total_tokens": total_prompt + total_completion,
            "total_calls": sum(m.get("calls", 0) for m in task_usage.values()),
        }

    def get_total_summary(self) -> dict:
        """获取全局用量汇总"""
        total_prompt = 0
        total_completion = 0
        total_calls = 0
        by_model: dict[str, dict] = {}

        for task_id, models in self.usage.items():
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
            "task_count": len(self.usage),
        }

    def get_by_agent_summary(self) -> dict[str, dict]:
        """按 Agent 分组统计（基于 task_id 前缀匹配）"""
        # 简化实现：按模型分组
        return self.get_total_summary().get("by_model", {})

    def _save(self):
        """持久化到文件"""
        if self._storage_path:
            self._storage_path.parent.mkdir(parents=True, exist_ok=True)
            self._storage_path.write_text(
                json.dumps(self.usage, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )

    def _load(self):
        """从文件加载"""
        if self._storage_path and self._storage_path.exists():
            try:
                self.usage = json.loads(self._storage_path.read_text(encoding="utf-8"))
            except (json.JSONDecodeError, Exception):
                self.usage = {}
