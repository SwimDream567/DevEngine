"""
任务管理 API — CRUD + 取消/重试

V10: 使用共享 task_store 模块，统一并发保护。
"""

import asyncio
import sys
from pathlib import Path
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, HTTPException

_project_root = str(Path(__file__).parent.parent.parent)
if _project_root not in sys.path:
    sys.path.insert(0, _project_root)

from server.models import TaskCreateRequest, TaskResponse
from server.task_store import load_tasks, save_tasks, get_async_lock

router = APIRouter()


@router.post("", response_model=TaskResponse)
async def create_task(req: TaskCreateRequest):
    """提交新任务"""
    lock = get_async_lock()
    async with lock:
        from server.task_store import load_tasks_sync, save_tasks_sync
        tasks = load_tasks_sync()
        new_task = {
            "id": f"task_{datetime.now().strftime('%Y%m%d_%H%M%S')}",
            "name": req.name,
            "description": req.description,
            "status": "pending",
            "priority": req.priority,
            "project_dir": req.project_dir,
            "created_at": datetime.now().isoformat(),
        }
        tasks.append(new_task)
        save_tasks_sync(tasks)
    return TaskResponse(**new_task)


@router.get("")
async def list_tasks(status: Optional[str] = None):
    """获取任务列表（支持按状态筛选）"""
    tasks = await load_tasks()
    if status:
        tasks = [t for t in tasks if t.get("status") == status]
    return tasks


@router.get("/{task_id}")
async def get_task(task_id: str):
    """获取任务详情"""
    tasks = await load_tasks()
    for t in tasks:
        if t.get("id") == task_id:
            return t
    raise HTTPException(status_code=404, detail="任务不存在")


@router.post("/{task_id}/cancel")
async def cancel_task(task_id: str):
    """取消任务"""
    lock = get_async_lock()
    async with lock:
        from server.task_store import load_tasks_sync, save_tasks_sync
        tasks = load_tasks_sync()
        for t in tasks:
            if t.get("id") == task_id:
                if t.get("status") in ("pending", "processing"):
                    t["status"] = "cancelled"
                    t["cancelled_at"] = datetime.now().isoformat()
                    save_tasks_sync(tasks)
                    return {"message": "已取消", "task_id": task_id}
                raise HTTPException(status_code=400, detail=f"无法取消状态为 {t.get('status')} 的任务")
        raise HTTPException(status_code=404, detail="任务不存在")


@router.post("/{task_id}/retry")
async def retry_task(task_id: str):
    """重试任务（支持 failed/cancelled/processing 状态，processing 表示强制重启卡死任务）"""
    lock = get_async_lock()
    async with lock:
        from server.task_store import load_tasks_sync, save_tasks_sync
        tasks = load_tasks_sync()
        for t in tasks:
            if t.get("id") == task_id:
                if t.get("status") in ("failed", "cancelled", "processing"):
                    t["status"] = "pending"
                    t["error"] = None
                    t["started_at"] = None
                    t["completed_at"] = None
                    t["result_summary"] = None
                    save_tasks_sync(tasks)
                    return {"message": "已重新入队", "task_id": task_id}
                raise HTTPException(status_code=400, detail=f"无法重试状态为 {t.get('status')} 的任务")
        raise HTTPException(status_code=404, detail="任务不存在")


@router.delete("/{task_id}")
async def delete_task(task_id: str):
    """删除任务"""
    lock = get_async_lock()
    async with lock:
        from server.task_store import load_tasks_sync, save_tasks_sync
        tasks = load_tasks_sync()
        original_len = len(tasks)
        tasks = [t for t in tasks if t.get("id") != task_id]
        if len(tasks) == original_len:
            raise HTTPException(status_code=404, detail="任务不存在")
        save_tasks_sync(tasks)
    return {"message": "已删除", "task_id": task_id}


@router.get("/{task_id}/report")
async def get_task_report(task_id: str):
    """获取任务的开发报告（匹配最新）"""
    tasks = await load_tasks()
    for t in tasks:
        if t.get("id") == task_id:
            project_dir = t.get("project_dir", "")
            report_dir = Path(project_dir) / "docs" / "reports"
            exact = Path(project_dir) / "docs" / "dev-report.md"
            if exact.exists():
                return {"content": exact.read_text(encoding="utf-8"), "path": str(exact)}
            if report_dir.exists():
                candidates = sorted(report_dir.glob("dev-report-*.md"), reverse=True)
                if candidates:
                    return {"content": candidates[0].read_text(encoding="utf-8"), "path": str(candidates[0])}
            raise HTTPException(status_code=404, detail="报告文件不存在")
    raise HTTPException(status_code=404, detail="任务不存在")


def _scan_files_sync(project_path: Path, project_dir: str) -> dict:
    """同步扫描文件树（在线程池中执行，不阻塞事件循环）"""
    import os
    if not project_path.exists():
        return {"tree": {}, "project_dir": project_dir, "total": 0}
    tree: dict = {}
    total = 0
    skip_dirs = {"node_modules", "target", ".git", "dist", ".idea", "__pycache__", "build", ".mvn", ".gradle"}
    code_exts = {".java", ".vue", ".ts", ".tsx", ".js", ".jsx", ".xml", ".yml", ".yaml",
                 ".html", ".css", ".scss", ".sql", ".json", ".properties", ".py", ".md", ".sh"}
    for dirpath, dirnames, filenames in os.walk(project_path):
        dirnames[:] = [d for d in dirnames if d not in skip_dirs and not d.startswith(".")]
        rel = os.path.relpath(dirpath, project_path)
        rel_parts: list[str] = [] if rel == "." else rel.replace("\\", "/").split("/")
        for fname in filenames:
            ext = os.path.splitext(fname)[1]
            if ext not in code_exts:
                continue
            total += 1
            node = tree
            for part in rel_parts:
                node = node.setdefault(part, {})
            node[fname] = True
    return {"tree": tree, "project_dir": project_dir, "total": total}


@router.get("/{task_id}/files")
async def get_task_files(task_id: str):
    """获取任务生成的文件列表（树形结构，轻量级不读文件内容）"""
    tasks = await load_tasks()
    for t in tasks:
        if t.get("id") == task_id:
            project_dir = t.get("project_dir", "")
            project_path = Path(project_dir)
            loop = asyncio.get_event_loop()
            return await loop.run_in_executor(None, _scan_files_sync, project_path, project_dir)
    raise HTTPException(status_code=404, detail="任务不存在")
