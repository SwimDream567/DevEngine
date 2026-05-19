"""
MCP 服务管理器 — 连接管理、工具发现、动态包装函数生成
"""

import asyncio
import inspect
import json
import os
import logging
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Any, Callable, Optional

logger = logging.getLogger("mcp_manager")

PROJECT_ROOT = Path(__file__).parent
CONFIG_FILE = PROJECT_ROOT / "mcp_services.json"

# JSON Schema 类型 → Python 类型映射
_SCHEMA_TYPE_MAP = {
    "string": str,
    "integer": int,
    "number": float,
    "boolean": bool,
    "array": list,
    "object": dict,
}


@dataclass
class McpServerConfig:
    server_id: str
    name: str
    transport: str  # "stdio" | "http" | "sse"
    command: Optional[str] = None
    args: list[str] = field(default_factory=list)
    env: dict[str, str] = field(default_factory=dict)
    url: Optional[str] = None
    enabled: bool = True
    auto_connect: bool = False


@dataclass
class McpToolInfo:
    server_id: str
    tool_name: str
    registry_name: str  # mcp_{server_id}_{tool_name}
    description: str
    input_schema: dict
    callable: Callable = field(repr=False)


class McpManager:
    """MCP 服务器连接管理器（单例）"""

    _instance: Optional["McpManager"] = None

    def __init__(self):
        self._configs: dict[str, McpServerConfig] = {}
        self._sessions: dict[str, Any] = {}  # ClientSession 实例
        self._transport_ctxs: dict[str, Any] = {}  # 传输层 context manager
        self._tools: dict[str, McpToolInfo] = {}  # registry_name -> info
        self._status: dict[str, str] = {}  # server_id -> connected/disconnected/error
        self._errors: dict[str, str] = {}
        self._failure_counts: dict[str, int] = {}

    @classmethod
    def get_instance(cls) -> "McpManager":
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    # ── 配置持久化 ──────────────────────────────────────

    def load_config(self) -> list[McpServerConfig]:
        if not CONFIG_FILE.exists():
            self._configs = {}
            return []
        try:
            data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
            servers = data.get("servers", [])
            self._configs = {}
            for s in servers:
                cfg = McpServerConfig(
                    server_id=s["server_id"],
                    name=s["name"],
                    transport=s.get("transport", "stdio"),
                    command=s.get("command"),
                    args=s.get("args", []),
                    env=s.get("env", {}),
                    url=s.get("url"),
                    enabled=s.get("enabled", True),
                    auto_connect=s.get("auto_connect", False),
                )
                self._configs[cfg.server_id] = cfg
                if cfg.server_id not in self._status:
                    self._status[cfg.server_id] = "disconnected"
            return list(self._configs.values())
        except Exception as e:
            logger.error(f"加载 MCP 配置失败: {e}")
            return []

    def save_config(self) -> None:
        data = {"servers": [asdict(c) for c in self._configs.values()]}
        CONFIG_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    def add_server(self, cfg: McpServerConfig) -> None:
        self._configs[cfg.server_id] = cfg
        self._status[cfg.server_id] = "disconnected"
        self.save_config()

    def update_server(self, server_id: str, updates: dict) -> None:
        cfg = self._configs.get(server_id)
        if not cfg:
            return
        for k, v in updates.items():
            if v is not None and hasattr(cfg, k):
                setattr(cfg, k, v)
        self.save_config()

    async def remove_server(self, server_id: str) -> None:
        if server_id in self._configs:
            del self._configs[server_id]
        await self._cleanup_server(server_id)
        self.save_config()

    def list_servers(self) -> list[dict]:
        result = []
        for sid, cfg in self._configs.items():
            status = self._status.get(sid, "disconnected")
            tool_count = sum(1 for t in self._tools.values() if t.server_id == sid)
            result.append({
                **asdict(cfg),
                "status": status,
                "tool_count": tool_count,
                "error": self._errors.get(sid, ""),
            })
        return result

    # ── 连接管理 ──────────────────────────────────────

    async def connect_server(self, server_id: str) -> dict:
        cfg = self._configs.get(server_id)
        if not cfg:
            return {"status": "error", "error": f"服务器 '{server_id}' 不存在"}

        if server_id in self._sessions:
            return {"status": "connected", "tools": self._get_server_tools(server_id)}

        self._status[server_id] = "connecting"
        self._errors.pop(server_id, None)

        try:
            if cfg.transport == "stdio":
                await self._connect_stdio(server_id, cfg)
            elif cfg.transport == "http":
                await self._connect_http(server_id, cfg)
            elif cfg.transport == "sse":
                await self._connect_sse(server_id, cfg)
            else:
                raise ValueError(f"不支持的传输类型: {cfg.transport}")

            tools = await self.discover_tools(server_id)
            self._status[server_id] = "connected"
            self._failure_counts[server_id] = 0
            logger.info(f"MCP '{server_id}' 已连接，发现 {len(tools)} 个工具")
            return {"status": "connected", "tools": tools}

        except Exception as e:
            self._status[server_id] = "error"
            self._errors[server_id] = str(e)
            await self._cleanup_server(server_id)
            logger.error(f"MCP '{server_id}' 连接失败: {e}")
            return {"status": "error", "error": str(e)}

    async def _connect_stdio(self, server_id: str, cfg: McpServerConfig) -> None:
        from mcp.client.stdio import stdio_client, StdioServerParameters

        merged_env = {**os.environ, **cfg.env}
        params = StdioServerParameters(
            command=cfg.command or "",
            args=cfg.args,
            env=merged_env,
        )
        transport_ctx = stdio_client(params)
        read, write = await transport_ctx.__aenter__()
        self._transport_ctxs[server_id] = transport_ctx

        from mcp.client.session import ClientSession
        session = ClientSession(read, write)
        await session.__aenter__()
        await session.initialize()
        self._sessions[server_id] = session

    async def _connect_http(self, server_id: str, cfg: McpServerConfig) -> None:
        from mcp.client.streamable_http import streamable_http_client
        from mcp.client.session import ClientSession

        transport_ctx = streamable_http_client(cfg.url)
        read_stream, write_stream, _ = await transport_ctx.__aenter__()
        self._transport_ctxs[server_id] = transport_ctx

        session = ClientSession(read_stream, write_stream)
        await session.__aenter__()
        await session.initialize()
        self._sessions[server_id] = session

    async def _connect_sse(self, server_id: str, cfg: McpServerConfig) -> None:
        from mcp.client.sse import sse_client
        from mcp.client.session import ClientSession

        transport_ctx = sse_client(cfg.url)
        read_stream, write_stream = await transport_ctx.__aenter__()
        self._transport_ctxs[server_id] = transport_ctx

        session = ClientSession(read_stream, write_stream)
        await session.__aenter__()
        await session.initialize()
        self._sessions[server_id] = session

    async def disconnect_server(self, server_id: str) -> dict:
        await self._cleanup_server(server_id)
        self._status[server_id] = "disconnected"
        logger.info(f"MCP '{server_id}' 已断开")
        return {"status": "disconnected"}

    async def connect_all(self) -> dict:
        connected, failed = 0, 0
        for sid, cfg in self._configs.items():
            if not cfg.enabled:
                continue
            if sid in self._sessions:
                connected += 1
                continue
            if cfg.auto_connect:
                result = await self.connect_server(sid)
                if result["status"] == "connected":
                    connected += 1
                else:
                    failed += 1
        return {"connected": connected, "failed": failed}

    async def disconnect_all(self) -> None:
        for sid in list(self._sessions.keys()):
            await self.disconnect_server(sid)

    async def _cleanup_server(self, server_id: str) -> None:
        # 移除该服务器的所有工具
        to_remove = [rn for rn, t in self._tools.items() if t.server_id == server_id]
        for rn in to_remove:
            del self._tools[rn]
        # 关闭 session
        session = self._sessions.pop(server_id, None)
        if session:
            try:
                await session.__aexit__(None, None, None)
            except Exception as e:
                logger.debug("关闭 MCP session %s 失败: %s", server_id, e)
        # 关闭传输层
        ctx = self._transport_ctxs.pop(server_id, None)
        if ctx:
            try:
                await ctx.__aexit__(None, None, None)
            except Exception as e:
                logger.debug("关闭 MCP transport %s 失败: %s", server_id, e)
        self._errors.pop(server_id, None)
        self._failure_counts.pop(server_id, None)

    # ── 工具发现 ──────────────────────────────────────

    async def discover_tools(self, server_id: str) -> list[dict]:
        session = self._sessions.get(server_id)
        if not session:
            return []

        result = await session.list_tools()
        tools_info = []

        for tool in result.tools:
            registry_name = f"mcp_{server_id.replace('-', '_')}_{tool.name}"
            description = tool.description or ""
            input_schema = tool.inputSchema if hasattr(tool, "inputSchema") else {}

            wrapper = self._create_tool_wrapper(server_id, tool.name, registry_name, description, input_schema)

            info = McpToolInfo(
                server_id=server_id,
                tool_name=tool.name,
                registry_name=registry_name,
                description=description,
                input_schema=input_schema,
                callable=wrapper,
            )
            self._tools[registry_name] = info
            tools_info.append({
                "name": tool.name,
                "registry_name": registry_name,
                "description": description,
                "input_schema": input_schema,
            })

        return tools_info

    def _create_tool_wrapper(self, server_id: str, tool_name: str,
                              registry_name: str, description: str,
                              input_schema: dict) -> Callable:
        manager = self
        properties = input_schema.get("properties", {})
        required = set(input_schema.get("required", []))

        # 构建 inspect.Parameter 列表（必选参数在前，可选在后）
        params = []
        required_params = []
        optional_params = []
        for prop_name, prop_schema in properties.items():
            prop_type = _SCHEMA_TYPE_MAP.get(prop_schema.get("type", "string"), str)
            if prop_name in required:
                required_params.append(inspect.Parameter(
                    prop_name,
                    inspect.Parameter.POSITIONAL_OR_KEYWORD,
                    annotation=prop_type,
                ))
            else:
                optional_params.append(inspect.Parameter(
                    prop_name,
                    inspect.Parameter.POSITIONAL_OR_KEYWORD,
                    default=None,
                    annotation=prop_type,
                ))
        params = required_params + optional_params

        async def wrapper(**kwargs):
            try:
                return await manager.call_tool(server_id, tool_name, kwargs)
            except Exception as e:
                return f"MCP Error ({server_id}/{tool_name}): {e}"

        # 设置签名和元数据供 AutoGen 内省
        wrapper.__signature__ = inspect.Signature(params)
        wrapper.__annotations__ = {p.name: p.annotation for p in params}
        wrapper.__name__ = registry_name

        # 构建 docstring
        param_docs = []
        for prop_name, prop_schema in properties.items():
            desc = prop_schema.get("description", prop_schema.get("type", ""))
            param_docs.append(f"    {prop_name}: {desc}")
        doc = description
        if param_docs:
            doc += "\n\nArgs:\n" + "\n".join(param_docs)
        wrapper.__doc__ = doc

        return wrapper

    # ── 工具调用 ──────────────────────────────────────

    async def call_tool(self, server_id: str, tool_name: str, arguments: dict) -> str:
        session = self._sessions.get(server_id)
        if not session:
            return f"MCP Error: 服务器 '{server_id}' 未连接"

        try:
            result = await asyncio.wait_for(
                session.call_tool(tool_name, arguments),
                timeout=60.0,
            )
            self._failure_counts[server_id] = 0
            if result.content:
                parts = []
                for block in result.content:
                    if hasattr(block, "text"):
                        parts.append(block.text)
                    elif hasattr(block, "data"):
                        parts.append(str(block.data))
                    else:
                        parts.append(str(block))
                return "\n".join(parts) if parts else str(result)
            return str(result)
        except asyncio.TimeoutError:
            self._failure_counts[server_id] = self._failure_counts.get(server_id, 0) + 1
            return f"MCP Error: 工具调用超时 (60s) - {server_id}/{tool_name}"
        except Exception as e:
            self._failure_counts[server_id] = self._failure_counts.get(server_id, 0) + 1
            if self._failure_counts[server_id] >= 3:
                self._status[server_id] = "degraded"
            return f"MCP Error: {e}"

    def get_server_tools(self, server_id: str) -> list[dict]:
        return self._get_server_tools(server_id)

    def _get_server_tools(self, server_id: str) -> list[dict]:
        return [
            {
                "name": t.tool_name,
                "registry_name": t.registry_name,
                "description": t.description,
                "input_schema": t.input_schema,
            }
            for t in self._tools.values()
            if t.server_id == server_id
        ]

    # ── TOOL_REGISTRY 注入 ──────────────────────────────

    def register_tools_to_registry(self, registry: dict) -> int:
        count = 0
        for info in self._tools.values():
            if info.server_id in self._sessions:
                registry[info.registry_name] = info.callable
                count += 1
        return count

    def unregister_tools_from_registry(self, registry: dict) -> int:
        count = 0
        for info in self._tools.values():
            if info.registry_name in registry:
                del registry[info.registry_name]
                count += 1
        return count


def get_mcp_manager() -> McpManager:
    return McpManager.get_instance()
