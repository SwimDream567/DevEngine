"""
系统设置 API — Provider 管理、日志查看、环境变量、运行状态、MCP 服务
"""

import json
import logging
import os
import sys
import platform
from pathlib import Path
from datetime import datetime

logger = logging.getLogger(__name__)
from collections import deque

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional

_project_root = str(Path(__file__).parent.parent.parent)
if _project_root not in sys.path:
    sys.path.insert(0, _project_root)

router = APIRouter()

# 全局 MCP Manager 实例
def _get_mcp():
    from mcp_manager import get_mcp_manager
    return get_mcp_manager()

START_TIME = datetime.now()
LOG_FILE = Path(_project_root) / "devengine.log"
ENV_FILE = Path(_project_root) / ".env"
OVERRIDE_FILE = Path(_project_root) / "providers_override.json"
MCP_FILE = Path(_project_root) / "mcp_services.json"


# ============================================================
# Helpers
# ============================================================

def _mask(value: str) -> str:
    if not value or len(value) <= 4:
        return "****" if value else ""
    return "*" * (len(value) - 4) + value[-4:]


def _is_secret(key: str) -> bool:
    k = key.upper()
    return any(s in k for s in ("KEY", "SECRET", "TOKEN", "PASSWORD", "API_KEY"))


def _parse_log_line(line: str) -> dict:
    line = line.strip()
    if not line:
        return {"timestamp": "", "level": "", "message": ""}
    level = "OTHER"
    msg = line
    ts = ""
    for lv in ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"):
        tag = f"{lv}:"
        if tag in line or f" {lv} " in line:
            level = lv
            break
    # 尝试提取时间戳 [YYYY-MM-DD HH:MM:SS] 或前 19 字符
    if line.startswith("[") and "]" in line:
        end = line.index("]")
        ts = line[1:end]
        msg = line[end + 1:].strip()
    elif len(line) > 19 and line[4] == "-" and line[13] == ":":
        ts = line[:19]
        msg = line[19:].strip()
    return {"timestamp": ts, "level": level, "message": msg}


def _tail_file(path: Path, n: int = 200) -> list[str]:
    if not path.exists():
        return []
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return list(deque(f, maxlen=n))


# ============================================================
# Providers
# ============================================================

class ProviderUpdateReq(BaseModel):
    name: Optional[str] = None
    base_url: Optional[str] = None
    api_key: Optional[str] = None
    models: Optional[dict] = None


@router.get("/providers")
async def list_providers():
    from config import PROVIDERS
    # 合并覆盖文件
    override = {}
    if OVERRIDE_FILE.exists():
        try:
            override = json.loads(OVERRIDE_FILE.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as e:
            logger.debug("读取 provider override 失败: %s", e)

    result = []
    for pid, p in PROVIDERS.items():
        o = override.get(pid, {})
        result.append({
            "id": pid,
            "name": o.get("name", p.name),
            "base_url": o.get("base_url", p.base_url),
            "api_key_masked": _mask(o.get("api_key", p.api_key)) if o.get("api_key", p.api_key) else "",
            "api_key_set": bool(o.get("api_key", p.api_key)),
            "models": o.get("models", p.models),
        })
    return result


@router.put("/providers/{provider_id}")
async def update_provider(provider_id: str, req: ProviderUpdateReq):
    from config import PROVIDERS
    if provider_id not in PROVIDERS:
        raise HTTPException(status_code=404, detail=f"Provider '{provider_id}' 不存在")

    override = {}
    if OVERRIDE_FILE.exists():
        try:
            override = json.loads(OVERRIDE_FILE.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as e:
            logger.debug("读取 provider override 失败: %s", e)

    entry = override.get(provider_id, {})
    if req.name is not None:
        entry["name"] = req.name
    if req.base_url is not None:
        entry["base_url"] = req.base_url
    if req.api_key is not None:
        entry["api_key"] = req.api_key
        # 同步写入 .env
        env_key = f"{provider_id.upper()}_API_KEY"
        try:
            from dotenv import set_key
            set_key(str(ENV_FILE), env_key, req.api_key)
        except Exception as e:
            logger.warning("写入 .env API Key 失败: %s", e)
    if req.models is not None:
        entry["models"] = req.models

    override[provider_id] = entry
    OVERRIDE_FILE.write_text(json.dumps(override, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"message": f"Provider '{provider_id}' 已更新"}


# ============================================================
# Logs
# ============================================================

@router.get("/logs")
async def get_logs(lines: int = 200):
    raw = _tail_file(LOG_FILE, lines)
    parsed = [_parse_log_line(l) for l in raw if l.strip()]
    total = 0
    if LOG_FILE.exists():
        with open(LOG_FILE, "r", encoding="utf-8", errors="replace") as f:
            total = sum(1 for _ in f)
    return {
        "lines": parsed,
        "total_lines": total,
        "file_path": str(LOG_FILE).replace("\\", "/"),
    }


# ============================================================
# Environment Variables
# ============================================================

@router.get("/env")
async def get_env():
    if not ENV_FILE.exists():
        return {"variables": [], "file_path": str(ENV_FILE).replace("\\", "/")}

    variables = []
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        secret = _is_secret(key)
        variables.append({
            "key": key,
            "value_masked": _mask(value) if secret else value,
            "is_secret": secret,
        })
    return {"variables": variables, "file_path": str(ENV_FILE).replace("\\", "/")}


class EnvUpdateReq(BaseModel):
    updates: dict


# ============================================================
# MCP Models
# ============================================================

class McpServerCreateReq(BaseModel):
    server_id: str
    name: str
    transport: str = "stdio"
    command: Optional[str] = None
    args: list[str] = []
    env: dict[str, str] = {}
    url: Optional[str] = None
    enabled: bool = True
    auto_connect: bool = False


class McpServerUpdateReq(BaseModel):
    name: Optional[str] = None
    transport: Optional[str] = None
    command: Optional[str] = None
    args: Optional[list[str]] = None
    env: Optional[dict[str, str]] = None
    url: Optional[str] = None
    enabled: Optional[bool] = None
    auto_connect: Optional[bool] = None


@router.put("/env")
async def update_env(req: EnvUpdateReq):
    try:
        from dotenv import set_key
        for k, v in req.updates.items():
            set_key(str(ENV_FILE), k, v)
        return {"message": f"已更新 {len(req.updates)} 个环境变量"}
    except Exception as e:
        return {"error": str(e)}


# ============================================================
# System Status
# ============================================================

@router.get("/status")
async def get_status():
    # Server
    uptime = (datetime.now() - START_TIME).total_seconds()

    # Agents
    agent_details = []
    agents_dir = Path(_project_root) / "agents"
    status_file = Path(_project_root) / "agent_status.json"
    live_status = {}
    if status_file.exists():
        try:
            live_status = json.loads(status_file.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as e:
            logger.debug("读取 agent_status.json 失败: %s", e)
    working = 0
    if agents_dir.exists():
        for d in sorted(agents_dir.iterdir()):
            if not d.is_dir():
                continue
            yf = d / "agent.yaml"
            if not yf.exists():
                continue
            key = d.name
            st = live_status.get(key, {})
            s = st.get("status", "idle")
            if s == "working":
                working += 1
            agent_details.append({"key": key, "status": s, "model": st.get("model", "")})

    # Tasks
    tasks_file = Path(_project_root) / "tasks.json"
    task_counts = {"total": 0, "pending": 0, "processing": 0, "done": 0, "failed": 0}
    if tasks_file.exists():
        try:
            tasks = json.loads(tasks_file.read_text(encoding="utf-8")).get("tasks", [])
            task_counts["total"] = len(tasks)
            for t in tasks:
                s = t.get("status", "")
                if s in task_counts:
                    task_counts[s] += 1
        except (json.JSONDecodeError, OSError) as e:
            logger.debug("读取 tasks.json 统计失败: %s", e)

    # System resources
    sys_info = {
        "python_version": platform.python_version(),
        "platform": platform.platform(),
        "cpu_percent": None,
        "memory_percent": None,
        "disk_usage": None,
    }
    try:
        import psutil
        sys_info["cpu_percent"] = psutil.cpu_percent(interval=0.1)
        mem = psutil.virtual_memory()
        sys_info["memory_percent"] = mem.percent
        disk = psutil.disk_usage(str(Path(_project_root).drive) + "\\")
        sys_info["disk_usage"] = {
            "total_gb": round(disk.total / (1024**3), 1),
            "used_gb": round(disk.used / (1024**3), 1),
            "percent": round(disk.percent, 1),
        }
    except ImportError:
        pass

    return {
        "server": {
            "status": "running",
            "version": "V8",
            "uptime_seconds": round(uptime),
            "started_at": START_TIME.isoformat(),
        },
        "agents": {
            "total": len(agent_details),
            "working": working,
            "idle": len(agent_details) - working,
            "details": agent_details,
        },
        "tasks": task_counts,
        "system": sys_info,
        "ws_connections": 0,
    }


# ============================================================
# MCP Services
# ============================================================

@router.get("/mcp")
async def list_mcp_servers():
    mcp = _get_mcp()
    mcp.load_config()
    servers = mcp.list_servers()
    return {"servers": servers}


@router.post("/mcp")
async def add_mcp_server(req: McpServerCreateReq):
    from mcp_manager import McpServerConfig
    mcp = _get_mcp()
    cfg = McpServerConfig(
        server_id=req.server_id,
        name=req.name,
        transport=req.transport,
        command=req.command,
        args=req.args,
        env=req.env,
        url=req.url,
        enabled=req.enabled,
        auto_connect=req.auto_connect,
    )
    mcp.add_server(cfg)
    return {"message": f"MCP 服务器 '{req.server_id}' 已添加"}


@router.put("/mcp/{server_id}")
async def update_mcp_server(server_id: str, req: McpServerUpdateReq):
    mcp = _get_mcp()
    updates = {k: v for k, v in req.model_dump().items() if v is not None}
    mcp.update_server(server_id, updates)
    return {"message": f"MCP 服务器 '{server_id}' 已更新"}


@router.delete("/mcp/{server_id}")
async def delete_mcp_server(server_id: str):
    mcp = _get_mcp()
    await mcp.disconnect_server(server_id)
    await mcp.remove_server(server_id)
    return {"message": f"MCP 服务器 '{server_id}' 已删除"}


@router.post("/mcp/{server_id}/connect")
async def connect_mcp_server(server_id: str):
    mcp = _get_mcp()
    result = await mcp.connect_server(server_id)
    return result


@router.post("/mcp/{server_id}/disconnect")
async def disconnect_mcp_server(server_id: str):
    mcp = _get_mcp()
    result = await mcp.disconnect_server(server_id)
    return result


@router.get("/mcp/{server_id}/tools")
async def get_mcp_server_tools(server_id: str):
    mcp = _get_mcp()
    tools = mcp.get_server_tools(server_id)
    return {"server_id": server_id, "tools": tools}


@router.post("/mcp/connect-all")
async def connect_all_mcp():
    mcp = _get_mcp()
    result = await mcp.connect_all()
    return result


# ── 开发配置 ──────────────────────────────────────────

DEV_CONFIG_FILE = Path(_project_root) / "dev_config.json"

_DEFAULT_CONFIG = {
    "output_dir": "D:/code/projects",
}


def _load_dev_config() -> dict:
    if DEV_CONFIG_FILE.exists():
        try:
            return json.loads(DEV_CONFIG_FILE.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as e:
            logger.debug("读取 dev_config.json 失败: %s", e)
    return dict(_DEFAULT_CONFIG)


def _save_dev_config(cfg: dict):
    DEV_CONFIG_FILE.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")


@router.get("/dev-config")
async def get_dev_config():
    return _load_dev_config()


@router.put("/dev-config")
async def update_dev_config(cfg: dict):
    current = _load_dev_config()
    current.update(cfg)
    _save_dev_config(current)
    return {"message": "已保存"}
