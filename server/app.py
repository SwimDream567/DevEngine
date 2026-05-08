"""
FastAPI 应用 — DevEngine V8 Web 后端

提供 REST API + WebSocket 实时推送。
"""

import asyncio
import json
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

app = FastAPI(title="DevEngine V8", version="8.0.0")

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
            except Exception:
                self.disconnect(ws)


manager = ConnectionManager()


@app.websocket("/ws/tasks")
async def task_websocket(ws: WebSocket):
    """实时推送任务状态变更"""
    await manager.connect(ws)
    try:
        while True:
            # 每 2 秒推送一次当前任务状态
            tasks_file = Path(_project_root) / "tasks.json"
            tasks = []
            if tasks_file.exists():
                try:
                    tasks = json.loads(tasks_file.read_text(encoding="utf-8")).get("tasks", [])
                except Exception:
                    pass

            await ws.send_json({
                "type": "status_update",
                "tasks": tasks,
                "timestamp": datetime.now().isoformat(),
            })
            await asyncio.sleep(2)
    except WebSocketDisconnect:
        manager.disconnect(ws)
    except Exception:
        manager.disconnect(ws)


# 健康检查
@app.get("/api/health")
async def health():
    return {"status": "ok", "version": "V8", "time": datetime.now().isoformat()}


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
