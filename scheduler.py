"""
TaskScheduler — 任务调度器（V7）

管理并发槽位、优先级队列、API 限流。
支持多项目并行执行，按优先级调度。
"""

import asyncio
from datetime import datetime
from typing import Optional

from task_runner import TaskRunner


class TaskScheduler:
    """任务调度器 — 管理并发槽位、优先级、API 限流"""

    def __init__(self, max_concurrent: int = 2):
        self.max_concurrent = max_concurrent
        self.runners: dict[str, TaskRunner] = {}     # task_id → TaskRunner
        self._semaphore = asyncio.Semaphore(max_concurrent)
        self._running_count = 0

    async def submit(self, task_id: str, requirement: str, project_dir: str,
                     priority: int = 0, task_name: str = "") -> str:
        """提交任务到调度器（异步启动，不阻塞）"""
        runner = TaskRunner(task_id, requirement, project_dir, priority, task_name)
        self.runners[task_id] = runner

        # 异步启动（不阻塞调用方）
        asyncio.create_task(self._run_with_semaphore(runner))
        return task_id

    async def _run_with_semaphore(self, runner: TaskRunner):
        """带并发限制的任务执行"""
        async with self._semaphore:
            self._running_count += 1
            try:
                await runner.run()
            finally:
                self._running_count -= 1

    def get_status(self) -> list[dict]:
        """获取所有任务状态（按优先级排序）"""
        return [
            r.to_dict()
            for r in sorted(self.runners.values(), key=lambda x: (-x.priority, x.started_at or ""))
        ]

    @property
    def available_slots(self) -> int:
        """可用并发槽位"""
        return self.max_concurrent - self._running_count

    def get_summary(self) -> dict:
        """获取调度器摘要"""
        runners = list(self.runners.values())
        return {
            "max_concurrent": self.max_concurrent,
            "running": self._running_count,
            "available_slots": self.available_slots,
            "total_submitted": len(runners),
            "done": sum(1 for r in runners if r.status == "done"),
            "failed": sum(1 for r in runners if r.status == "failed"),
            "running_tasks": sum(1 for r in runners if r.status == "running"),
            "pending_tasks": sum(1 for r in runners if r.status == "pending"),
            "updated_at": datetime.now().isoformat(),
        }

    def cancel(self, task_id: str) -> bool:
        """取消待执行的任务（运行中的无法取消）"""
        runner = self.runners.get(task_id)
        if runner and runner.status == "pending":
            runner.status = "cancelled"
            return True
        return False


def next_task_by_priority(tasks: list[dict]) -> Optional[dict]:
    """按优先级取下一个待执行任务

    priority 越大越优先，默认 0。
    """
    pending = [t for t in tasks if t.get("status") == "pending"]
    if not pending:
        return None
    return sorted(pending, key=lambda x: -x.get("priority", 0))[0]
