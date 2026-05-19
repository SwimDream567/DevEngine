"""
MCP Agent 集成测试 — 验证 Agent 能否发现并调用 MCP 工具
"""
import asyncio
import sys
import os

sys.path.insert(0, str(os.path.dirname(__file__)))

# 设置 UTF-8 输出
os.environ["PYTHONIOENCODING"] = "utf-8"


async def main():
    print("=" * 60)
    print("MCP Agent 集成测试")
    print("=" * 60)

    # 1. 连接 MCP 服务器
    print("\n[1] 连接 MCP 服务器...")
    from mcp_manager import get_mcp_manager
    manager = get_mcp_manager()
    configs = manager.load_config()
    print(f"  已加载 {len(configs)} 个服务器配置")

    for cfg in configs:
        print(f"\n  连接 {cfg.server_id} ({cfg.name})...")
        result = await manager.connect_server(cfg.server_id)
        if result["status"] == "connected":
            tools = result["tools"]
            print(f"  ✅ 已连接，发现 {len(tools)} 个工具:")
            for t in tools[:5]:
                print(f"     - {t['registry_name']}: {t['description'][:60]}")
            if len(tools) > 5:
                print(f"     ... 共 {len(tools)} 个")
        else:
            print(f"  ❌ 连接失败: {result.get('error', 'unknown')}")

    # 2. 注册工具到 TOOL_REGISTRY
    print("\n[2] 注册 MCP 工具到 TOOL_REGISTRY...")
    TOOL_REGISTRY = {}
    count = manager.register_tools_to_registry(TOOL_REGISTRY)
    print(f"  ✅ 已注册 {count} 个工具")
    for name in sorted(TOOL_REGISTRY.keys())[:5]:
        func = TOOL_REGISTRY[name]
        print(f"     - {name}: {func.__doc__[:60] if func.__doc__ else 'no doc'}")

    # 3. 创建 AutoGen Agent
    print("\n[3] 创建 AutoGen Agent (带 MCP 工具)...")
    from autogen_engine import create_llm_client, PROVIDERS
    from autogen_agentchat.agents import AssistantAgent

    # 优先使用 deepseek（GLM 余额不足，MiMo 有 thinking 模式兼容问题）
    provider_id = "deepseek"
    model_name = PROVIDERS[provider_id].models.get("coder", "deepseek-chat")
    if provider_id not in PROVIDERS or not PROVIDERS[provider_id].api_key:
        for pid, p in PROVIDERS.items():
            if p.api_key and p.base_url:
                provider_id = pid
                model_name = list(p.models.values())[0]
                break

    if not provider_id:
        print("  ❌ 没有可用的 Provider")
        return

    print(f"  使用 Provider: {provider_id}, Model: {model_name}")

    client = create_llm_client(provider_id, model_name)

    # 只给 MySQL MCP 工具（减少上下文占用）
    mcp_tools = [v for k, v in TOOL_REGISTRY.items() if "mysql" in k]
    print(f"  MCP 工具数: {len(mcp_tools)}")

    agent = AssistantAgent(
        name="mcp_tester",
        model_client=client,
        system_message="You are a database assistant. Use the MCP tools provided to answer questions about databases.",
        tools=mcp_tools,
        reflect_on_tool_use=True,
        max_tool_iterations=5,
    )
    print(f"  ✅ Agent 已创建")

    # 4. 发送任务
    print("\n[4] 发送测试任务...")
    from autogen_agentchat.messages import TextMessage

    task = "List all databases in the MySQL server using the mcp tools available. Show the result."
    print(f"  任务: {task}")

    result = await agent.run(task=task)

    print("\n[5] Agent 响应:")
    print("-" * 60)
    for msg in result.messages:
        if hasattr(msg, "content") and msg.content:
            content = str(msg.content)
            if len(content) > 500:
                content = content[:500] + "..."
            print(f"  [{type(msg).__name__}] {content}")
    print("-" * 60)

    # 清理
    print("\n[6] 清理 MCP 连接...")
    await manager.disconnect_all()
    print("  ✅ 已断开所有连接")
    print("\n测试完成!")


if __name__ == "__main__":
    asyncio.run(main())
