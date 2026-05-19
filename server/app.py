"""
FastAPI 应用 — DevEngine V9 Web 后端

提供 REST API + WebSocket 实时推送。
"""

import asyncio
import json
import logging
import os
import sys
from pathlib import Path
from datetime import datetime

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

# 确保项目根目录在 sys.path 中
_project_root = str(Path(__file__).parent.parent)
if _project_root not in sys.path:
    sys.path.insert(0, _project_root)

from server.routes.tasks import router as tasks_router
from server.routes.costs import router as costs_router
from server.routes.agents import router as agents_router
from server.routes.settings import router as settings_router

app = FastAPI(title="DevEngine V9", version="9.0.0")

# CORS — 允许 Vue dev server 访问
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# REST API 路由
app.include_router(tasks_router, prefix="/api/tasks", tags=["tasks"])
app.include_router(costs_router, prefix="/api/costs", tags=["costs"])
app.include_router(agents_router, prefix="/api/agents", tags=["agents"])
app.include_router(settings_router, prefix="/api/settings", tags=["settings"])


# ============================================================
# WebSocket — 实时推送任务状态
# ============================================================

class ConnectionManager:
    """WebSocket 连接管理"""

    def __init__(self):
        self.active: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket):
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, data: dict):
        for ws in self.active:
            try:
                await ws.send_json(data)
            except Exception as e:
                logging.getLogger(__name__).debug("WebSocket 推送失败，断开连接: %s", e)
                self.disconnect(ws)


manager = ConnectionManager()


@app.websocket("/ws/tasks")
async def task_websocket(ws: WebSocket):
    """事件驱动实时推送任务状态变更"""
    from server.task_store import load_tasks, get_task_update_event

    await manager.connect(ws)
    event = get_task_update_event()
    logger = logging.getLogger(__name__)

    try:
        # 首次连接立即推送一次
        tasks = await load_tasks()
        await ws.send_json({
            "type": "status_update",
            "tasks": tasks,
            "timestamp": datetime.now().isoformat(),
        })

        while True:
            # 等待任务数据变更，30 秒超时发心跳
            try:
                await asyncio.wait_for(event.wait(), timeout=30)
                event.clear()
            except asyncio.TimeoutError:
                # 心跳：防止代理/负载均衡器断开空闲连接
                try:
                    await ws.send_json({"type": "heartbeat", "timestamp": datetime.now().isoformat()})
                except Exception:
                    break
                continue

            # 数据变更，推送最新状态
            tasks = await load_tasks()
            await ws.send_json({
                "type": "status_update",
                "tasks": tasks,
                "timestamp": datetime.now().isoformat(),
            })
    except WebSocketDisconnect:
        manager.disconnect(ws)
    except Exception as e:
        logger.warning("WebSocket 任务推送异常: %s", e)
        manager.disconnect(ws)


# 健康检查
@app.get("/api/health")
async def health():
    return {"status": "ok", "version": "V9", "time": datetime.now().isoformat()}


# 目录浏览 — 供前端目录选择器调用
@app.get("/api/fs/listdir")
async def list_directory(path: str = "D:/code"):
    """列出指定目录下的子目录"""
    import os
    p = Path(path)
    if not p.exists() or not p.is_dir():
        return {"path": path, "dirs": [], "error": "Directory not found"}
    try:
        dirs = []
        for item in sorted(p.iterdir()):
            if item.is_dir() and not item.name.startswith("."):
                dirs.append({
                    "name": item.name,
                    "path": str(item).replace("\\", "/"),
                })
        return {"path": str(p).replace("\\", "/"), "dirs": dirs}
    except PermissionError:
        return {"path": path, "dirs": [], "error": "Permission denied"}


# 静态文件（生产模式：Vue 构建产物）
web_dist = Path(_project_root) / "web" / "dist"
if web_dist.exists():
    app.mount("/", StaticFiles(directory=str(web_dist), html=True), name="web")
