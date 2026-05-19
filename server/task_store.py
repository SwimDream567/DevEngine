"""
共享任务存储 — 统一 tasks.json 读写 + 并发锁

供 server/routes/tasks.py 和 autogen_engine.py daemon 共用，
防止并发竞态。
"""

import asyncio
import json
import logging
import tempfile
from pathlib import Path

logger = logging.getLogger(__name__)

TASKS_FILE = Path(__file__).parent.parent / "tasks.json"

# 异步锁（用于 FastAPI async 上下文）
_async_lock = asyncio.Lock()

# 事件驱动：任务数据变更时通知 WebSocket 推送
_task_update_event = asyncio.Event()


def load_tasks_sync() -> list:
    """同步读取 tasks.json（无线程安全保护，仅用于单线程场景）"""
    if not TASKS_FILE.exists():
        return []
    try:
        return json.loads(TASKS_FILE.read_text(encoding="utf-8")).get("tasks", [])
    except (json.JSONDecodeError, OSError) as e:
        logger.warning("读取 tasks.json 失败: %s", e)
        return []


def save_tasks_sync(tasks: list):
    """同步写入 tasks.json（原子写入：先写临时文件再 rename）"""
    TASKS_FILE.parent.mkdir(parents=True, exist_ok=True)
    try:
        fd, tmp_path = tempfile.mkstemp(
            dir=str(TASKS_FILE.parent), suffix=".tmp", prefix="tasks_"
        )
        with open(fd, "w", encoding="utf-8") as f:
            json.dump({"tasks": tasks}, f, ensure_ascii=False, indent=2)
        Path(tmp_path).replace(TASKS_FILE)
        notify_task_update()
    except OSError as e:
        logger.error("写入 tasks.json 失败: %s", e)
        # 清理临时文件
        try:
            Path(tmp_path).unlink(missing_ok=True)
        except Exception:
            pass
        raise


async def load_tasks() -> list:
    """异步读取 tasks.json（在 async_lock 保护下）"""
    async with _async_lock:
        return load_tasks_sync()


async def save_tasks(tasks: list):
    """异步写入 tasks.json（在 async_lock 保护下）"""
    async with _async_lock:
        save_tasks_sync(tasks)


def get_async_lock() -> asyncio.Lock:
    """获取异步锁实例（供需要手动管理锁的场景）"""
    return _async_lock


def notify_task_update():
    """通知任务数据已变更（唤醒 WebSocket 推送）"""
    _task_update_event.set()


def get_task_update_event() -> asyncio.Event:
    """获取任务更新事件实例（供 WebSocket 使用）"""
    return _task_update_event
