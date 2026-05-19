"""
TaskRunner — 独立任务执行器（V7）

每个并发任务创建独立的 TaskRunner，拥有自己的 Agent 缓存，
避免多个任务争抢同一个 Agent 实例导致对话历史交叉。
"""

import asyncio
from datetime import datetime
from typing import Callable, Optional

from autogen_agentchat.agents import AssistantAgent


class TaskRunner:
    """独立任务执行器 — 每个任务有自己的 Agent 缓存"""

    def __init__(self, task_id: str, requirement: str, project_dir: str,
                 priority: int = 0, task_name: str = ""):
        self.task_id = task_id
        self.requirement = requirement
        self.project_dir = project_dir
        self.priority = priority
        self.task_name = task_name

        # 任务级别的 Agent 缓存（不与其它任务共享）
        self._agents_cache: dict[str, AssistantAgent] = {}

        # 状态
        self.status: str = "pending"       # pending / running / done / failed
        self.started_at: str | None = None
        self.completed_at: str | None = None
        self.elapsed: float = 0
        self.result: dict | None = None
        self.error: str | None = None

    def get_agent(self, key: str, force_recreate: bool = False) -> AssistantAgent:
        """获取 Agent（任务级别的缓存，不与其它任务共享）"""
        # 延迟导入避免循环依赖
        from autogen_engine import create_agent
        if force_recreate or key not in self._agents_cache:
            self._agents_cache[key] = create_agent(key)
        return self._agents_cache[key]

    async def run(self):
        """执行完整开发流程"""
        self.status = "running"
        self.started_at = datetime.now().isoformat()
        try:
            # 延迟导入，传入独立的 Agent 工厂
            from autogen_engine import run_dev
            self.result = await run_dev(
                self.requirement,
                self.project_dir,
                agent_factory=self.get_agent,
                task_name=self.task_name,
            )
            self.status = "done"
        except asyncio.CancelledError:
            self.status = "failed"
            self.error = "任务被取消"
            raise
        except Exception as e:
            self.status = "failed"
            self.error = str(e)
            import traceback
            traceback.print_exc()
        finally:
            self.completed_at = datetime.now().isoformat()
            if self.started_at:
                self.elapsed = (datetime.now() - datetime.fromisoformat(self.started_at)).total_seconds()
            self._agents_cache.clear()  # 释放 Agent 实例
            # 确保任务结束时清理 Agent 状态
            try:
                from autogen_engine import _clear_all_agent_status
                _clear_all_agent_status()
            except Exception as e:
                import logging
                logging.getLogger(__name__).debug("清理 Agent 状态失败: %s", e)

    def to_dict(self) -> dict:
        """序列化为字典"""
        return {
            "task_id": self.task_id,
            "requirement": self.requirement[:60],
            "project_dir": self.project_dir,
            "priority": self.priority,
            "status": self.status,
            "started_at": self.started_at,
            "completed_at": self.completed_at,
            "elapsed": round(self.elapsed, 1),
            "error": self.error,
            "file_count": len(self.result.get("written_files", [])) if self.result else 0,
            "total_lines": self.result.get("validation", {}).get("total_lines", 0) if self.result else 0,
        }
