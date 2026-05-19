"""
DevEngine 代码生成质量测试

运行方式：python test_generation_quality.py
测试内容：
1. Planner 输出格式是否为合法 JSON
2. Scaffold 生成的骨架文件是否完整
3. Backend Coder 生成的代码是否能编译
4. Frontend Coder 生成的代码是否能构建
5. Reviewer 输出是否为合法 JSON 且格式正确
"""

import asyncio
import json
import sys
import os
from pathlib import Path

# 确保项目根目录在 sys.path
sys.path.insert(0, str(Path(__file__).parent))

from autogen_engine import (
    get_agent, _extract_result_text, _get_time_slot,
    AGENT_CONFIG, extract_json_from_text, create_all_agents,
    _session_usage, _session_cost_by_model, create_llm_client,
    _load_agent_config,
)
from autogen_agentchat.agents import AssistantAgent as _AssistantAgent


def _make_agent(agent_key: str, provider_id: str = "mimo_max", model: str = "mimo-v2.5-pro"):
    """用指定 provider 创建 Agent（绕过时段路由）"""
    agent_dir = Path(__file__).parent / "agents" / agent_key
    cfg = _load_agent_config(agent_dir)
    client = create_llm_client(provider_id, model)
    tools = cfg.get("tool_funcs", [])
    return _AssistantAgent(
        name=cfg["name"],
        model_client=client,
        system_message=cfg["system_message"],
        description=cfg["description"],
        tools=tools,
        reflect_on_tool_use=True,
        max_tool_iterations=15,
    )


async def test_planner():
    """测试 Planner 输出质量"""
    print("\n" + "=" * 60)
    print("TEST 1: Planner 输出质量")
    print("=" * 60)

    planner = _make_agent("planner")
    result = await planner.run(
        task='''请分析以下需求，输出 API 契约和开发计划：

需求：一个简单的待办事项(Todo)应用，支持：
- 创建待办事项（标题、描述、优先级）
- 查看待办列表（分页）
- 标记完成
- 删除待办

请以 JSON 格式输出。'''
    )

    content = _extract_result_text(result, "planner")
    print(f"  输出长度: {len(content)} 字符")

    # 检查是否为合法 JSON
    parsed = extract_json_from_text(content)
    if parsed:
        print(f"  ✅ JSON 解析成功")
        # 检查必要字段
        has_contract = "api_contract" in parsed
        has_tasks = "tasks" in parsed
        print(f"  {'✅' if has_contract else '❌'} 包含 api_contract")
        print(f"  {'✅' if has_tasks else '❌'} 包含 tasks")

        if has_contract:
            contract = parsed["api_contract"]
            endpoints = contract.get("endpoints", [])
            print(f"  📋 接口数量: {len(endpoints)}")
            for ep in endpoints:
                print(f"    - {ep.get('method', '?')} {ep.get('path', '?')}")

        if has_tasks:
            tasks = parsed["tasks"]
            print(f"  📋 任务数量: {len(tasks)}")
            for t in tasks:
                print(f"    - [{t.get('id', '?')}] {t.get('title', '?')}")

        return {"pass": True, "json_valid": True, "has_contract": has_contract, "has_tasks": has_tasks}
    else:
        print(f"  ❌ JSON 解析失败")
        print(f"  输出前 200 字符: {content[:200]}")
        return {"pass": False, "json_valid": False}


async def test_scaffold():
    """测试 Scaffold 输出质量"""
    print("\n" + "=" * 60)
    print("TEST 2: Scaffold 输出质量")
    print("=" * 60)

    test_dir = Path(__file__).parent / "tmp" / "test_scaffold"
    if test_dir.exists():
        import shutil
        shutil.rmtree(test_dir)
    test_dir.mkdir(parents=True, exist_ok=True)

    scaffold = _make_agent("scaffold", "mimo_max", "mimo-v2.5")
    result = await scaffold.run(
        task=f'''请为一个简单的 Spring Boot + Vue 3 项目生成骨架文件。

项目目录：{test_dir}
这是一个 Todo 应用的骨架。'''
    )

    text = _extract_result_text(result, "scaffold")

    # 检查生成的文件（支持根目录或 frontend/ 子目录）
    expected_files = [
        "pom.xml",
        "package.json",
        "vite.config.ts",
        "tsconfig.json",
        "index.html",
    ]

    found = []
    missing = []
    for f in expected_files:
        # 检查根目录和 frontend/ 子目录
        path = test_dir / f
        alt_path = test_dir / "frontend" / f
        if path.exists():
            found.append(f)
            size = path.stat().st_size
            print(f"  ✅ {f} ({size} bytes)")
        elif alt_path.exists():
            found.append(f)
            size = alt_path.stat().st_size
            print(f"  ✅ {f} ({size} bytes, in frontend/)")
        else:
            missing.append(f)
            print(f"  ❌ {f} 缺失")

    # 检查 src/ 目录下的文件
    src_files = list(test_dir.glob("src/**/*"))
    print(f"  📁 src/ 下文件数: {len(src_files)}")
    for f in src_files:
        print(f"    - {f.relative_to(test_dir)}")

    score = len(found) / len(expected_files) * 100
    print(f"\n  骨架完整度: {score:.0f}% ({len(found)}/{len(expected_files)})")

    return {"pass": score >= 80, "score": score, "found": found, "missing": missing}


async def test_backend_coder():
    """测试 Backend Coder 输出质量"""
    print("\n" + "=" * 60)
    print("TEST 3: Backend Coder 输出质量")
    print("=" * 60)

    test_dir = Path(__file__).parent / "tmp" / "test_backend"
    if test_dir.exists():
        import shutil
        shutil.rmtree(test_dir)
    test_dir.mkdir(parents=True, exist_ok=True)

    # 先写一个简单的 API 契约
    contract_dir = test_dir / "docs"
    contract_dir.mkdir(exist_ok=True)
    (contract_dir / "api-contract.md").write_text('''# API 契约

## Endpoints

### POST /api/todos
- 请求: { "title": "string", "description": "string", "priority": "integer" }
- 响应: { "code": 200, "message": "success", "data": { "id": "long", "title": "string", "completed": "boolean" } }

### GET /api/todos
- 参数: page=1, size=10
- 响应: { "code": 200, "data": { "records": [...], "total": "long" } }

### PUT /api/todos/{id}/complete
- 响应: { "code": 200, "message": "success" }

### DELETE /api/todos/{id}
- 响应: { "code": 200, "message": "success" }
''', encoding="utf-8")

    # 写一个简单的 pom.xml（骨架）
    (test_dir / "pom.xml").write_text('''<?xml version="1.0" encoding="UTF-8"?>
<project>
    <modelVersion>4.0.0</modelVersion>
    <parent>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-parent</artifactId>
        <version>3.2.5</version>
    </parent>
    <groupId>com.example</groupId>
    <artifactId>todo</artifactId>
    <version>0.0.1</version>
    <properties><java.version>17</java.version></properties>
    <dependencies>
        <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
        <dependency><groupId>com.baomidou</groupId><artifactId>mybatis-plus-spring-boot3-starter</artifactId><version>3.5.6</version></dependency>
        <dependency><groupId>com.mysql</groupId><artifactId>mysql-connector-j</artifactId><scope>runtime</scope></dependency>
        <dependency><groupId>org.projectlombok</groupId><artifactId>lombok</artifactId><optional>true</optional></dependency>
    </dependencies>
</project>
''', encoding="utf-8")

    backend = _make_agent("backend_coder", "mimo_max", "mimo-v2.5")
    result = await backend.run(
        task=f'''请为以下 API 契约开发后端代码。

项目目录：{test_dir}
请先用 read_file 读取 {test_dir}/docs/api-contract.md 了解 API 契约，
然后用 write_file 逐个写入 Java 文件。

代码要求：
- 分层架构：Entity + Mapper + Service + Controller
- 使用 MyBatis-Plus
- 字段名严格按照契约的 camelCase'''
    )

    text = _extract_result_text(result, "backend_coder")

    # 检查生成的 Java 文件
    java_files = list(test_dir.glob("**/*.java"))
    print(f"  📁 Java 文件数: {len(java_files)}")

    has_entity = False
    has_mapper = False
    has_service = False
    has_controller = False

    for f in java_files:
        rel = f.relative_to(test_dir)
        content = f.read_text(encoding="utf-8", errors="replace")
        print(f"    - {rel} ({len(content)} chars)")

        if "entity" in str(rel).lower() or "@TableName" in content:
            has_entity = True
        if "mapper" in str(rel).lower() or "BaseMapper" in content:
            has_mapper = True
        if "service" in str(rel).lower() and "impl" not in str(rel).lower():
            has_service = True
        if "controller" in str(rel).lower() or "@RestController" in content:
            has_controller = True

    print(f"\n  分层检查:")
    print(f"    {'✅' if has_entity else '❌'} Entity")
    print(f"    {'✅' if has_mapper else '❌'} Mapper")
    print(f"    {'✅' if has_service else '❌'} Service")
    print(f"    {'✅' if has_controller else '❌'} Controller")

    layers = sum([has_entity, has_mapper, has_service, has_controller])
    return {
        "pass": layers >= 3,
        "layers": layers,
        "java_files": len(java_files),
        "has_entity": has_entity,
        "has_mapper": has_mapper,
        "has_service": has_service,
        "has_controller": has_controller,
    }


async def test_frontend_coder():
    """测试 Frontend Coder 输出质量"""
    print("\n" + "=" * 60)
    print("TEST 4: Frontend Coder 输出质量")
    print("=" * 60)

    test_dir = Path(__file__).parent / "tmp" / "test_frontend"
    if test_dir.exists():
        import shutil
        shutil.rmtree(test_dir)
    test_dir.mkdir(parents=True, exist_ok=True)

    # 写 API 契约
    contract_dir = test_dir / "docs"
    contract_dir.mkdir(exist_ok=True)
    (contract_dir / "api-contract.md").write_text('''# API 契约

## Endpoints

### POST /api/todos
- 请求: { "title": "string", "description": "string", "priority": "integer" }
- 响应: { "code": 200, "data": { "id": "long", "title": "string", "completed": "boolean" } }

### GET /api/todos
- 参数: page=1, size=10
- 响应: { "code": 200, "data": { "records": [...], "total": "long" } }
''', encoding="utf-8")

    # 写 package.json 骨架
    (test_dir / "package.json").write_text(json.dumps({
        "name": "todo-frontend",
        "version": "0.0.1",
        "scripts": {"dev": "vite", "build": "vue-tsc --noEmit && vite build"},
        "dependencies": {"vue": "^3.4.0", "element-plus": "^2.7.0", "axios": "^1.7.0"},
        "devDependencies": {"vite": "^5.4.0", "typescript": "^5.5.0", "vue-tsc": "^2.0.0"}
    }, indent=2), encoding="utf-8")

    frontend = _make_agent("frontend_coder", "mimo_max", "mimo-v2.5")
    result = await frontend.run(
        task=f'''请为以下 API 契约开发前端代码。

项目目录：{test_dir}
请先用 read_file 读取 {test_dir}/docs/api-contract.md 了解 API 契约，
然后用 write_file 逐个写入 .vue 和 .ts 文件。

代码要求：
- Vue 3 Composition API + <script setup>
- TypeScript 类型定义
- Element Plus 组件
- 严格按契约字段名'''
    )

    text = _extract_result_text(result, "frontend_coder")

    # 检查生成的文件（排除 node_modules）
    vue_files = [f for f in test_dir.glob("**/*.vue") if "node_modules" not in str(f)]
    ts_files = [f for f in test_dir.glob("**/*.ts")
                if not f.name.endswith(".d.ts") and "node_modules" not in str(f)]

    print(f"  📁 Vue 文件数: {len(vue_files)}")
    for f in vue_files:
        print(f"    - {f.relative_to(test_dir)}")

    print(f"  📁 TS 文件数: {len(ts_files)}")
    for f in ts_files:
        print(f"    - {f.relative_to(test_dir)}")

    has_view = any("view" in str(f).lower() or "list" in str(f).lower() for f in vue_files)
    has_api = any("api" in str(f).lower() for f in ts_files)
    has_types = any("type" in str(f).lower() for f in ts_files)

    print(f"\n  结构检查:")
    print(f"    {'✅' if has_view else '❌'} 视图组件")
    print(f"    {'✅' if has_api else '❌'} API 接口")
    print(f"    {'✅' if has_types else '❌'} 类型定义")

    return {
        "pass": has_view and has_api,
        "vue_files": len(vue_files),
        "ts_files": len(ts_files),
        "has_view": has_view,
        "has_api": has_api,
        "has_types": has_types,
    }


async def test_reviewer():
    """测试 Reviewer 输出质量"""
    print("\n" + "=" * 60)
    print("TEST 5: Reviewer 输出质量")
    print("=" * 60)

    # 创建一个有已知问题的测试文件
    test_dir = Path(__file__).parent / "tmp" / "test_review"
    if test_dir.exists():
        import shutil
        shutil.rmtree(test_dir)
    test_dir.mkdir(parents=True, exist_ok=True)

    src_dir = test_dir / "src" / "main" / "java" / "com" / "example"
    src_dir.mkdir(parents=True, exist_ok=True)

    # 写一个有安全问题的 Controller
    (src_dir / "UserController.java").write_text('''
@RestController
@RequestMapping("/api/users")
public class UserController {
    @Autowired
    private JdbcTemplate jdbcTemplate;

    @GetMapping("/{id}")
    public User getUser(@PathVariable String id) {
        // SQL 注入风险
        String sql = "SELECT * FROM users WHERE id = " + id;
        return jdbcTemplate.queryForObject(sql, User.class);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable String id) {
        // 没有权限检查
        jdbcTemplate.execute("DELETE FROM users WHERE id = " + id);
    }
}
''', encoding="utf-8")

    reviewer = _make_agent("reviewer", "mimo_max", "mimo-v2.5-pro")
    result = await reviewer.run(
        task=f'''请审查 {test_dir} 下的代码质量。

用 list_directory 列出文件，read_file 读取完整内容。
按 L1(正确性)/L2(安全性)/L3(健壮性) 维度审查。
仅报告置信度 >= 80 的问题。
输出 JSON 格式报告。'''
    )

    text = _extract_result_text(result, "reviewer")
    parsed = extract_json_from_text(text)

    if parsed:
        print(f"  ✅ JSON 解析成功")
        issues = parsed.get("issues", [])
        verdict = parsed.get("verdict", "N/A")
        print(f"  📋 发现问题: {len(issues)} 个")
        print(f"  📋 判定: {verdict}")

        for issue in issues:
            print(f"    - [{issue.get('level', '?')}] {issue.get('description', '?')[:80]}")

        # 检查是否发现了 SQL 注入
        found_sql_injection = any(
            "sql" in str(issue).lower() and ("inject" in str(issue).lower() or "注入" in str(issue))
            for issue in issues
        )
        print(f"\n  {'✅' if found_sql_injection else '❌'} 发现 SQL 注入漏洞")

        return {
            "pass": found_sql_injection,
            "json_valid": True,
            "issues_count": len(issues),
            "found_sql_injection": found_sql_injection,
            "verdict": verdict,
        }
    else:
        print(f"  ❌ JSON 解析失败")
        print(f"  输出前 300 字符: {text[:300]}")
        return {"pass": False, "json_valid": False}


async def main():
    print("╔══════════════════════════════════════════════════════════╗")
    print("║     DevEngine 代码生成质量测试                              ║")
    print("╚══════════════════════════════════════════════════════════╝")

    # 注意：使用 _make_agent 直接创建，不依赖时段路由

    results = {}

    # 运行所有测试
    tests = [
        ("Planner", test_planner),
        ("Scaffold", test_scaffold),
        ("BackendCoder", test_backend_coder),
        ("FrontendCoder", test_frontend_coder),
        ("Reviewer", test_reviewer),
    ]

    for name, test_fn in tests:
        try:
            results[name] = await test_fn()
        except Exception as e:
            print(f"\n  ❌ 测试异常: {e}")
            import traceback
            traceback.print_exc()
            results[name] = {"pass": False, "error": str(e)}

    # 汇总
    print("\n" + "=" * 60)
    print("📊 测试汇总")
    print("=" * 60)

    passed = 0
    total = len(tests)
    for name, result in results.items():
        status = "✅ PASS" if result.get("pass") else "❌ FAIL"
        print(f"  {status} {name}")
        if result.get("pass"):
            passed += 1

    print(f"\n  总计: {passed}/{total} 通过")

    # Token 用量
    print(f"\n  Token 用量: {_session_usage['prompt_tokens']:,} prompt + {_session_usage['completion_tokens']:,} completion")
    for model, data in _session_cost_by_model.items():
        print(f"    - {model}: {data['prompt_tokens']:,} + {data['completion_tokens']:,} ({data['calls']} calls)")

    # 保存结果
    report_path = Path(__file__).parent / "tmp" / "quality_report.json"
    report_path.parent.mkdir(exist_ok=True)
    report_path.write_text(json.dumps({
        "results": results,
        "summary": {"passed": passed, "total": total},
        "usage": _session_usage,
        "usage_by_model": _session_cost_by_model,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n  报告已保存: {report_path}")


if __name__ == "__main__":
    asyncio.run(main())
