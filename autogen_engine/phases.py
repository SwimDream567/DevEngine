"""
工作流阶段 — Phase 0~5 的完整实现

Phase 0: 项目上下文采集
Phase 1: 需求规划 + API 契约
Phase 1.5: 骨架生成
Phase 2: 前后端并行编码
Phase 3: 编译 + 测试 + 审查全并行
Phase 4: 闭环迭代修复
Phase 5: Git 提交 + 开发报告
"""

import asyncio
import json
import logging
from pathlib import Path

from code_writer import CodeWriter
from tools import run_command, extract_json_from_text

from .project_context import (
    ProjectContext, _get_directory_tree, _read_key_files,
    _scan_java_classes, _scan_vue_components, _detect_response_format,
    _detect_package_name, _detect_base_class, _detect_missing_skeleton,
    _build_existing_code_summary, _get_recent_commits, _count_file_changes,
    _scan_existing_files, _detect_tech_stack,
)
from .agents import get_agent
from .helpers import (
    _with_timeout, _extract_result_text, _format_contract, _truncate,
    _classify_build_errors, _build_fix_prompt, _all_pass,
)

logger = logging.getLogger("devengine")


async def phase_env_check(project_dir: str) -> ProjectContext:
    """Phase 0: 项目上下文采集（V6 重写）

    采集项目的完整上下文：结构、代码、风格、Git 历史。
    返回 ProjectContext 贯穿所有 Phase。
    """
    print("\n" + "=" * 60)
    print("🔍 Phase 0: 项目上下文采集")
    print("=" * 60)

    project_path = Path(project_dir)

    # 1. 基础检测
    is_new = not project_path.exists() or not any(
        p for p in project_path.iterdir() if p.name not in (".git",)
    )

    if is_new:
        print(f"  🆕 新项目，创建目录: {project_dir}")
        project_path.mkdir(parents=True, exist_ok=True)
        for subdir in ["src", "docs", "docs/plans", "docs/reports"]:
            (project_path / subdir).mkdir(parents=True, exist_ok=True)
        print("  ✅ 基础目录结构已创建")
    else:
        print(f"  📂 已有项目: {project_dir}")

    # 2. 目录树
    directory_tree = _get_directory_tree(project_dir)

    # 3. 技术栈检测
    _, tech_stack = _detect_tech_stack(project_dir)

    # 4. 文件扫描
    existing_files = _scan_existing_files(project_dir) if not is_new else {}
    file_count = len(existing_files)

    # 5. 关键文件内容
    key_files = _read_key_files(project_dir, tech_stack)

    # 6. 已有代码扫描
    existing_entities = _scan_java_classes(project_dir, "entity")
    existing_controllers = _scan_java_classes(project_dir, "controller")
    existing_services = _scan_java_classes(project_dir, "service")
    existing_vue_components = _scan_vue_components(project_dir)

    # 7. 风格检测
    response_format = _detect_response_format(project_dir)
    package_name = _detect_package_name(project_dir)
    base_controller = _detect_base_class(project_dir, "Controller")

    # 8. Git 历史
    recent_commits = _get_recent_commits(project_dir)

    # 9. Git 状态
    git_result = run_command("git status --short", cwd=project_dir, timeout=5)
    git_status = git_result["stdout"].strip()[:500] if git_result["returncode"] == 0 else ""

    ctx = ProjectContext(
        project_dir=project_dir,
        is_new_project=is_new,
        tech_stack=tech_stack,
        file_count=file_count,
        git_status=git_status,
        directory_tree=directory_tree,
        existing_files=existing_files,
        key_files=key_files,
        existing_entities=existing_entities,
        existing_controllers=existing_controllers,
        existing_services=existing_services,
        existing_vue_components=existing_vue_components,
        response_format=response_format,
        base_controller=base_controller,
        package_name=package_name,
        recent_commits=recent_commits,
    )

    # 打印摘要
    print(f"  📊 技术栈: {', '.join(tech_stack) if tech_stack else '未检测到'}")
    print(f"  📊 文件数: {file_count}")
    print(f"  📊 Entity: {len(existing_entities)} | Controller: {len(existing_controllers)} | Service: {len(existing_services)}")
    print(f"  📊 Vue 组件: {len(existing_vue_components)}")
    if response_format:
        print(f"  📊 响应格式: {response_format}")
    if package_name:
        print(f"  📊 包名: {package_name}")
    print(f"  📊 最近提交: {len(recent_commits)} 条")

    return ctx


async def phase_plan(requirement: str, writer: CodeWriter, ctx: ProjectContext) -> dict:
    """Phase 1: 需求规划（V6：基于项目现状规划）"""
    print("\n" + "=" * 60)
    print("📋 Phase 1: 需求分析 + API 契约设计")
    print("=" * 60)

    context_desc = ""
    if not ctx.is_new_project:
        existing_summary = _build_existing_code_summary(ctx)
        context_desc = f"""
## 项目现状（必须阅读，只规划增量部分）

{existing_summary}

重要：
- 只规划【新增】的接口和模型，不要重复已有的
- 新接口应与已有接口风格保持一致
- 如果需求已由现有代码实现，指出哪些已完成、哪些需要补充
"""

    planner = get_agent("planner")
    result = await planner.run(
        task=f"""请分析以下需求，输出完整的 API 契约和开发计划：
{context_desc}
需求：{requirement}

请以 JSON 格式输出，包含：
{{
  "api_contract": {{
    "endpoints": [
      {{ "path": "/api/...", "method": "GET/POST/PUT/DELETE", "request": "...", "response": "..." }}
    ],
    "models": [...],
    "notes": "..."
  }},
  "tasks": [
    {{ "id": "fe-1", "title": "...", "parallel": true, "depends_on": [] }}
  ]
}}"""
    )

    content = _extract_result_text(result, "planner")
    plan = extract_json_from_text(content)

    if plan:
        api_contract = plan.get("api_contract", {})
        if api_contract:
            writer.write_contract(api_contract)
        writer.write_plan(plan)
    else:
        plan = {"api_contract": content, "tasks": [], "raw": content}

    return plan


async def phase_scaffold(requirement: str, writer: CodeWriter, ctx: ProjectContext) -> list[str]:
    """Phase 1.5: 骨架生成（V6：智能跳过已有文件）"""
    print("\n" + "=" * 60)
    print("🏗️  Phase 1.5: 项目骨架生成")
    print("=" * 60)

    project_dir = ctx.project_dir

    if not ctx.is_new_project:
        missing = _detect_missing_skeleton(ctx)
        if not missing:
            print("  ✅ 项目骨架完整，跳过 Scaffold")
            return []
        else:
            print(f"  📋 缺少骨架文件: {', '.join(missing)}")

        existing_files_list = "\n".join(f"- {f}" for f in ctx.key_files.keys())
        scaffold = get_agent("scaffold")
        result = await scaffold.run(
            task=f"""项目已有骨架，只需补充缺失文件。

项目目录：{project_dir}
目录结构：
{ctx.directory_tree}

已有的骨架文件（不要覆盖）：
{existing_files_list or '- 无'}

需要补充的文件：{', '.join(missing)}

只生成缺失的文件，用 write_file 写入。写完后用 file_exists 验证。"""
        )
    else:
        scaffold = get_agent("scaffold")
        result = await scaffold.run(
            task=f"""请为以下需求生成 Spring Boot 3.x + Vue 3 + TypeScript + Element Plus 项目的完整骨架文件。

需求：{requirement}
项目目录：{project_dir}

请用 write_file 工具逐个写入骨架文件到 {project_dir}/ 下。
写完后用 file_exists 验证每个文件是否存在。"""
        )

    text = _extract_result_text(result, "scaffold")

    project_path = Path(project_dir)
    code_files = (
        list(project_path.glob("pom.xml"))
        + list(project_path.glob("package.json"))
        + list(project_path.glob("src/**/*.java"))
        + list(project_path.glob("src/**/*.vue"))
        + list(project_path.glob("src/**/*.ts"))
        + list(project_path.glob("*.html"))
        + list(project_path.glob("*.ts"))
    )
    files = [str(f) for f in code_files]

    if not files:
        print("  ⚠️ Agent 未通过工具写入文件，尝试 fallback 解析...")
        files = writer.write_agent_output("Scaffold", text)

    print(f"\n  ✅ 骨架生成完成！写入 {len(files)} 个文件")
    return files


async def phase_code_parallel(api_contract: str, requirement: str, writer: CodeWriter,
                               ctx: ProjectContext) -> dict:
    """Phase 2: 前后端并行开发（V6：基于现有代码增量开发）"""
    print("\n" + "=" * 60)
    print("💻 Phase 2: 前后端 ⚡ 并行开发")
    print("=" * 60)

    project_dir = ctx.project_dir

    existing_summary = _build_existing_code_summary(ctx) if not ctx.is_new_project else ""
    incremental_note = ""
    if not ctx.is_new_project:
        incremental_note = """
重要：
- 先用 list_directory 查看已有文件
- 用 read_file 读取已有的文件了解现有风格
- 只新增或修改必要的文件，不要重写已有文件
- 保持与现有代码的命名风格一致"""

    fe_context = f"""
## 已有项目上下文
{existing_summary}
""" if existing_summary else ""

    fe_task = get_agent("frontend_coder").run(
        task=f"""请{'在已有项目基础上增量' if not ctx.is_new_project else ''}开发前端代码。

需求：{requirement}
项目目录：{project_dir}
{fe_context}
请先用 read_file 读取 {project_dir}/docs/api-contract.md 获取 API 契约，
然后用 list_directory 查看项目结构，
最后用 write_file 逐个写入所有前端文件（.vue 和 .ts）。
{incremental_note}

写完后运行 npm install && npm run build 验证构建是否通过。"""
    )

    be_style_note = ""
    if not ctx.is_new_project:
        be_style_parts = []
        if ctx.response_format:
            be_style_parts.append(f"- 复用已有的 {ctx.response_format} 响应格式")
        if ctx.package_name:
            be_style_parts.append(f"- 新代码放在 {ctx.package_name} 包下")
        if ctx.base_controller:
            be_style_parts.append(f"- Controller 继承 {ctx.base_controller}")
        be_style_note = "\n".join(be_style_parts) if be_style_parts else "- 只新增文件，不要覆盖已有代码"

    be_task = get_agent("backend_coder").run(
        task=f"""请{'在已有项目基础上增量' if not ctx.is_new_project else ''}开发后端代码。

需求：{requirement}
项目目录：{project_dir}
{fe_context}
请先用 read_file 读取 {project_dir}/docs/api-contract.md 获取 API 契约，
然后用 list_directory 查看项目结构，
最后用 write_file 逐个写入所有 Java 文件。
{incremental_note}
{be_style_note}

写完后运行 mvn compile 验证编译是否通过。"""
    )

    fe_result, be_result = await asyncio.gather(fe_task, be_task)

    fe_text = _extract_result_text(fe_result, "frontend_coder")
    be_text = _extract_result_text(be_result, "backend_coder")

    project_path = Path(project_dir)
    fe_code_files = (
        list(project_path.glob("**/*.vue")) +
        list(project_path.glob("**/*.tsx")) +
        list(project_path.glob("**/*.jsx"))
    )
    fe_code_files = [f for f in fe_code_files if "node_modules" not in str(f) and "target" not in str(f)]
    ts_files = [f for f in project_path.glob("**/*.ts")
                if "node_modules" not in str(f) and "target" not in str(f)
                and not f.name.endswith(".d.ts")
                and f.name not in ("vite.config.ts", "tsconfig.ts", "env.d.ts")]
    fe_code_files.extend(ts_files)

    be_code_files = [f for f in project_path.glob("**/*.java")
                     if "node_modules" not in str(f) and "target" not in str(f)]

    if not fe_code_files and not be_code_files:
        print("  ⚠️ Agent 未通过工具写入文件，尝试 fallback 解析...")
        fe_files_written = writer.write_agent_output("FrontendCoder", fe_text)
        be_files_written = writer.write_agent_output("BackendCoder", be_text)
        fe_code_files = [Path(f) for f in fe_files_written]
        be_code_files = [Path(f) for f in be_files_written]
    else:
        if not fe_code_files:
            print("  ⚠️ 前端 Agent 未写入文件，尝试 fallback...")
            fe_files_written = writer.write_agent_output("FrontendCoder", fe_text)
            fe_code_files = [Path(f) for f in fe_files_written]
        if not be_code_files:
            print("  ⚠️ 后端 Agent 未写入文件，尝试 fallback...")
            be_files_written = writer.write_agent_output("BackendCoder", be_text)
            be_code_files = [Path(f) for f in be_files_written]

    fe_files = [str(f.relative_to(project_path)) for f in fe_code_files if f.is_file()]
    be_files = [str(f.relative_to(project_path)) for f in be_code_files if f.is_file()]

    be_has_controller = any("controller" in f.lower() or "Controller" in f for f in be_files)
    be_has_service = any("service" in f.lower() or "Service" in f for f in be_files)
    be_has_mapper = any("mapper" in f.lower() or "Mapper" in f or "repository" in f.lower() for f in be_files)
    fe_has_component = any(f.endswith(".vue") for f in fe_files)

    print(f"\n  ✅ 前后端并行完成！")
    print(f"  📁 前端文件: {len(fe_files)} 个 {'✅ 有组件' if fe_has_component else '⚠️ 无组件'}")
    print(f"  📁 后端文件: {len(be_files)} 个 {'✅ 有控制器' if be_has_controller else '⚠️ 无控制器'} "
          f"{'✅ 有服务层' if be_has_service else '⚠️ 无服务层'} "
          f"{'✅ 有Mapper' if be_has_mapper else '⚠️ 无Mapper'}")

    return {
        "frontend": fe_text,
        "backend": be_text,
        "frontend_files": fe_files,
        "backend_files": be_files,
        "completeness": {
            "fe_has_component": fe_has_component,
            "be_has_controller": be_has_controller,
            "be_has_service": be_has_service,
            "be_has_mapper": be_has_mapper,
        },
    }


async def phase_validate(project_dir: str, writer: CodeWriter) -> dict:
    """Phase 3: 代码验证 — 基础检查 + 编译验证（V4 增强版）"""
    print("\n" + "=" * 60)
    print("✅ Phase 3: 代码验证")
    print("=" * 60)

    project_path = Path(project_dir)

    all_code_patterns = ["**/*.java", "**/*.vue", "**/*.ts", "**/*.xml", "**/*.yml",
                         "**/*.json", "**/*.html", "**/*.css", "**/*.sql"]
    all_code_files = []
    for pattern in all_code_patterns:
        all_code_files.extend(project_path.glob(pattern))
    all_code_files = [f for f in all_code_files
                      if "node_modules" not in str(f) and "target" not in str(f)]

    valid_files = []
    total_lines = 0

    for f in all_code_files:
        if f.is_file() and f.stat().st_size > 0:
            valid_files.append(str(f))
            try:
                content = f.read_text(encoding="utf-8", errors="replace")
                total_lines += len(content.splitlines())
            except OSError as e:
                logger.debug("读取文件 %s 统计行数失败: %s", f, e)

    print(f"  📊 有效代码文件: {len(valid_files)}")
    print(f"  📊 总代码行数: {total_lines}")

    maven_result = None
    npm_result = None

    pom_locations = list(project_path.glob("**/pom.xml"))
    pom_locations = [p for p in pom_locations if "target" not in str(p)]
    root_pom = project_path / "pom.xml"
    backend_pom = project_path / "backend" / "pom.xml"
    maven_cwd = project_dir
    if root_pom.exists():
        maven_cwd = project_dir
    elif backend_pom.exists():
        maven_cwd = str(project_path / "backend")
    elif pom_locations:
        maven_cwd = str(pom_locations[0].parent)

    if root_pom.exists() or backend_pom.exists() or pom_locations:
        print(f"  🔨 检测到 Maven 项目 ({maven_cwd})，尝试编译...")
        result = run_command("mvn compile -q", cwd=maven_cwd, timeout=120)
        if result["returncode"] == 0:
            print("  ✅ Maven 编译成功！")
            maven_result = {"success": True, "errors": [], "tool": "maven"}
        else:
            errors = result["stderr"][-2000:] if result["stderr"] else result["stdout"][-2000:]
            if "mvn" in result["stderr"].lower() and "not found" in result["stderr"].lower():
                print("  ⚠️ 未检测到 mvn，跳过后端编译验证")
                maven_result = {"success": False, "errors": ["mvn not found"], "tool": "none"}
            else:
                print("  ❌ Maven 编译失败")
                maven_result = {"success": False, "errors": [errors], "tool": "maven"}

    pkg_locations = list(project_path.glob("**/package.json"))
    pkg_locations = [p for p in pkg_locations if "node_modules" not in str(p)]
    root_pkg = project_path / "package.json"
    frontend_pkg = project_path / "frontend" / "package.json"
    web_pkg = project_path / "web" / "package.json"
    npm_cwd = project_dir
    if root_pkg.exists():
        npm_cwd = project_dir
    elif frontend_pkg.exists():
        npm_cwd = str(project_path / "frontend")
    elif web_pkg.exists():
        npm_cwd = str(project_path / "web")
    elif pkg_locations:
        npm_cwd = str(pkg_locations[0].parent)

    if root_pkg.exists() or frontend_pkg.exists() or web_pkg.exists() or pkg_locations:
        print(f"  🔨 检测到前端项目 ({npm_cwd})，尝试构建...")
        install_result = run_command("npm install", cwd=npm_cwd, timeout=120)
        if install_result["returncode"] == 0:
            build = run_command("npm run build", cwd=npm_cwd, timeout=60)
            if build["returncode"] == 0:
                print("  ✅ 前端构建成功！")
                npm_result = {"success": True, "errors": [], "tool": "npm"}
            else:
                errors = build["stderr"][-2000:] if build["stderr"] else build["stdout"][-2000:]
                print("  ❌ 前端构建失败")
                npm_result = {"success": False, "errors": [errors], "tool": "npm"}
        else:
            print("  ⚠️ npm install 失败，跳过前端构建")
            npm_result = {"success": False, "errors": ["npm install failed"], "tool": "none"}

    all_errors = []
    all_success = True
    tools_used = []
    for r in [maven_result, npm_result]:
        if r is not None:
            all_errors.extend(r.get("errors", []))
            if not r["success"]:
                all_success = False
            if r.get("tool") and r["tool"] != "none":
                tools_used.append(r["tool"])

    build_result = {
        "success": all_success and (maven_result is not None or npm_result is not None),
        "errors": all_errors,
        "tool": "+".join(tools_used) if tools_used else "none",
    }

    return {
        "valid_files": valid_files,
        "total_files": len(all_code_files),
        "valid_count": len(valid_files),
        "total_lines": total_lines,
        "build": build_result,
    }


async def phase_validate_and_test(api_contract: str, code: dict, project_dir: str,
                                   writer: CodeWriter, ctx: ProjectContext = None) -> dict:
    """Phase 3: 编译 + 测试 + 审查 全并行（V5 合并）"""
    print("\n" + "=" * 60)
    print("✅ Phase 3: 编译 + 测试 + 审查 ⚡ 全并行")
    print("=" * 60)

    contract_str = _format_contract(api_contract)

    compile_task = phase_validate(project_dir, writer)

    api_task = get_agent("api_tester", force_recreate=True).run(
        task=f"""基于以下 API 契约，进行接口测试。

API 契约：
{contract_str}

项目目录：{project_dir}

工作流程：
1. 用 read_file 读取 {project_dir}/docs/api-contract.md 获取完整契约
2. 用 run_command("mvn spring-boot:run", cwd="{project_dir}", timeout=60) 尝试启动后端
3. 用 run_command("curl -s http://localhost:8080/actuator/health") 检查是否启动成功
4. 如果启动成功，对每个接口执行 curl 测试：
   - 正常请求（200 OK）
   - 参数缺失（400 Bad Request）
   - 资源不存在（404）
5. 如果启动失败，报告"后端启动失败，降级为契约格式验证"
6. 输出 JSON 格式报告：{{"total": N, "passed": N, "failed": N, "verdict": "PASS/FAIL", "details": [...]}}"""
    )

    ui_task = get_agent("ui_tester", force_recreate=True).run(
        task=f"""基于以下 API 契约，设计 E2E 测试用例。

API 契约：
{contract_str}

项目目录：{project_dir}

工作流程：
1. 用 read_file 读取 {project_dir}/docs/api-contract.md
2. 用 list_directory 查看前端文件结构
3. 设计覆盖核心流程的测试用例：列表、新增、编辑、删除、搜索
4. 输出 JSON 格式 E2E 测试报告"""
    )

    review_task = get_agent("reviewer", force_recreate=True).run(
        task=f"""请审查 {project_dir} 下的代码质量和安全性。

工作流程：
1. 用 list_directory 列出所有 .java 和 .vue 文件
2. 逐个用 read_file 读取完整文件内容
3. 用 search_in_file 搜索 "TODO", "FIXME", "eval", "password" 等关键模式
4. 按 L1(正确性)/L2(安全性)/L3(健壮性) 三个维度审查
5. 仅报告置信度 ≥80 的问题
6. 输出 JSON 格式审查报告：{{"issues": [...], "verdict": "PASS/FAIL"}}"""
    )

    compile_result, api_result, ui_result, review_result = await asyncio.gather(
        _with_timeout(compile_task, "编译检查"),
        _with_timeout(api_task, "API 测试"),
        _with_timeout(ui_task, "UI 测试"),
        _with_timeout(review_task, "代码审查"),
    )

    api_text = _extract_result_text(api_result, "api_tester")
    ui_text = _extract_result_text(ui_result, "ui_tester")
    review_text = _extract_result_text(review_result, "reviewer")

    writer.write_report("api_test", api_text)
    writer.write_report("ui_test", ui_text)
    writer.write_report("review", review_text)

    print("\n  ✅ 编译+测试+审查全并行完成！")

    return {
        "build": compile_result["build"],
        "valid_files": compile_result["valid_files"],
        "total_lines": compile_result["total_lines"],
        "api_test": api_text,
        "ui_test": ui_text,
        "review": review_text,
    }


async def phase_iterate(validation: dict, tests: dict, api_contract: str,
                        project_dir: str, writer: CodeWriter, ctx: ProjectContext = None,
                        max_rounds: int = 2) -> dict:
    """Phase 4: 闭环迭代修复（V5 重写）"""
    print("\n" + "=" * 60)
    print("🔄 Phase 4: 闭环迭代修复")
    print("=" * 60)

    fe_issues, be_issues = _classify_build_errors(validation, tests)
    total_issues = len(fe_issues) + len(be_issues)

    api_test = extract_json_from_text(tests.get("api_test", "")) if tests else None
    ui_test = extract_json_from_text(tests.get("ui_test", "")) if tests else None
    review = extract_json_from_text(tests.get("review", "")) if tests else None
    api_verdict = api_test.get("verdict", "N/A") if api_test else "N/A"
    ui_verdict = ui_test.get("verdict", "N/A") if ui_test else "N/A"
    review_verdict = review.get("verdict", "N/A") if review else "N/A"

    print(f"  📊 编译: {'✅ 通过' if validation and validation.get('build', {}).get('success') else '❌ 失败'}")
    print(f"  📊 API 测试: {api_verdict}")
    print(f"  📊 UI 测试: {ui_verdict}")
    print(f"  📊 代码审查: {review_verdict}")
    print(f"  📋 前端问题: {len(fe_issues)} 个 | 后端问题: {len(be_issues)} 个")

    if not fe_issues and not be_issues:
        print("  ✅ 所有检查通过，无需修复")
        return {"rounds": 0, "fixed": True, "issues_found": 0}

    for round_num in range(1, max_rounds + 1):
        print(f"\n  🔄 修复轮次 {round_num}/{max_rounds}")

        tasks = []
        if fe_issues:
            fe_agent = get_agent("frontend_coder", force_recreate=True)
            tasks.append(fe_agent.run(task=_build_fix_prompt(fe_issues, project_dir, "frontend")))
            print(f"    🔧 前端修复中... ({len(fe_issues)} 个问题)")
        if be_issues:
            be_agent = get_agent("backend_coder", force_recreate=True)
            tasks.append(be_agent.run(task=_build_fix_prompt(be_issues, project_dir, "backend")))
            print(f"    🔧 后端修复中... ({len(be_issues)} 个问题)")

        if not tasks:
            return {"rounds": round_num - 1, "fixed": True, "issues_found": total_issues}

        await asyncio.gather(*tasks, return_exceptions=True)

        print("  🔨 重新编译验证...")
        val_result = await phase_validate(project_dir, writer)
        validation = val_result

        if not validation.get("build", {}).get("success"):
            print(f"  ❌ 编译仍然失败，继续修复...")
            fe_issues, be_issues = _classify_build_errors(validation, tests)
            continue

        print("  🧪 编译通过，重跑测试和审查...")
        contract_str = _format_contract(api_contract)

        api_task = get_agent("api_tester", force_recreate=True).run(
            task=f"""基于以下 API 契约，进行接口测试。

API 契约：
{contract_str}

项目目录：{project_dir}

工作流程：
1. 用 read_file 读取 {project_dir}/docs/api-contract.md
2. 尝试用 run_command 启动后端并 curl 测试
3. 如果后端无法启动，降级为契约格式验证
4. 输出 JSON 格式报告"""
        )
        ui_task = get_agent("ui_tester", force_recreate=True).run(
            task=f"""基于 API 契约设计 E2E 测试用例。

API 契约：
{contract_str}

项目目录：{project_dir}

用 read_file 读取契约，list_directory 查看前端文件，设计测试用例。输出 JSON 报告。"""
        )
        review_task = get_agent("reviewer", force_recreate=True).run(
            task=f"""请审查 {project_dir} 下的代码质量。

用 list_directory 列出文件，read_file 读取完整内容，按 L1/L2/L3 维度审查。
仅报告置信度 ≥80 的问题。输出 JSON 报告。"""
        )

        api_r, ui_r, review_r = await asyncio.gather(
            _with_timeout(api_task, "API 测试(重跑)"),
            _with_timeout(ui_task, "UI 测试(重跑)"),
            _with_timeout(review_task, "代码审查(重跑)"),
        )
        tests = {
            "api_test": _extract_result_text(api_r, "api_tester"),
            "ui_test": _extract_result_text(ui_r, "ui_tester"),
            "review": _extract_result_text(review_r, "reviewer"),
        }

        writer.write_report("api_test", tests["api_test"])
        writer.write_report("ui_test", tests["ui_test"])
        writer.write_report("review", tests["review"])

        if _all_pass(validation, tests):
            print(f"  ✅ 修复成功（第 {round_num} 轮），所有检查通过")
            return {"rounds": round_num, "fixed": True, "issues_found": total_issues}

        fe_issues, be_issues = _classify_build_errors(validation, tests)
        print(f"  ⚠️ 仍有残留问题：前端 {len(fe_issues)} 个 | 后端 {len(be_issues)} 个")

    print(f"  ⚠️ 达到最大修复轮次 ({max_rounds})")
    return {"rounds": max_rounds, "fixed": False, "issues_found": total_issues}


async def phase_commit(project_dir: str, requirement: str, files: list[str]) -> str:
    """Phase 5: Git 提交"""
    print("\n" + "=" * 60)
    print("📦 Phase 5: Git 提交")
    print("=" * 60)

    gitignore_path = Path(project_dir) / ".gitignore"
    if not gitignore_path.exists():
        gitignore_content = """target/
node_modules/
dist/
*.class
*.jar
*.log
.env
"""
        gitignore_path.write_text(gitignore_content, encoding="utf-8")

    add_result = run_command("git add .", cwd=project_dir, timeout=30)
    if add_result["returncode"] != 0:
        print(f"  ⚠️ git add 失败: {add_result['stderr']}")
        return ""

    status_result = run_command("git diff --cached --stat", cwd=project_dir, timeout=10)
    if status_result["stdout"]:
        print(f"  📋 变更文件:\n{status_result['stdout'][:500]}")

    summary = requirement[:50].replace('"', '\\"')
    commit_msg = f"feat: {summary}"

    result = run_command(f'git commit -m "{commit_msg}"', cwd=project_dir, timeout=30)
    if result["returncode"] == 0:
        log_result = run_command("git log -1 --format=%H", cwd=project_dir, timeout=5)
        commit_hash = log_result["stdout"].strip()
        print(f"  ✅ 提交成功: {commit_hash[:8]}")
        print(f"  📝 提交信息: {commit_msg}")
        return commit_hash
    else:
        print(f"  ⚠️ 提交失败: {result['stderr']}")
        return ""


async def phase_report(project_dir: str, requirement: str, plan: dict, code: dict,
                       tests: dict, iterate_result: dict, commit_hash: str,
                       elapsed: float, writer: CodeWriter) -> str:
    """Phase 5.5: 生成开发报告"""
    print("\n" + "=" * 60)
    print("📝 Phase 5.5: 生成开发报告")
    print("=" * 60)

    api_test_raw = tests.get("api_test", "")
    ui_test_raw = tests.get("ui_test", "")
    review_raw = tests.get("review", "")

    api_test = extract_json_from_text(api_test_raw)
    ui_test = extract_json_from_text(ui_test_raw)
    review = extract_json_from_text(review_raw)

    def _verdict(parsed_json: dict | None, raw_text: str) -> str:
        if parsed_json:
            return parsed_json.get("verdict", "N/A")
        text_upper = raw_text.upper()
        if "PASS" in text_upper and "FAIL" not in text_upper:
            return "PASS"
        if "FAIL" in text_upper:
            return "FAIL"
        if "⚠️" in raw_text or "ERROR" in text_upper or "启动失败" in raw_text:
            return "SKIP"
        return "N/A"

    api_verdict = _verdict(api_test, api_test_raw)
    ui_verdict = _verdict(ui_test, ui_test_raw)
    review_verdict = _verdict(review, review_raw)

    written_files = writer.get_written_files()
    project_path = Path(project_dir) if project_dir else None
    actual_code_files = []
    if project_path and project_path.exists():
        for ext in ['*.java', '*.vue', '*.ts', '*.tsx', '*.js', '*.jsx', '*.xml', '*.yml', '*.sql']:
            actual_code_files.extend(str(f.relative_to(project_path)) for f in project_path.rglob(ext)
                                     if 'node_modules' not in str(f) and 'target' not in str(f) and '.git' not in str(f))

    file_list = "\n".join(f"- `{f}`" for f in written_files) if written_files else "无"

    fe_count = len(code.get('frontend_files', []))
    be_count = len(code.get('backend_files', []))
    if fe_count == 0 and be_count == 0 and actual_code_files:
        fe_count = sum(1 for f in actual_code_files if f.endswith(('.vue', '.ts', '.tsx', '.js', '.jsx')))
        be_count = sum(1 for f in actual_code_files if f.endswith(('.java', '.xml', '.yml', '.sql')))

    report = f"""## 执行摘要
- 引擎: DevEngine V9 (AutoGen 0.10)
- 耗时: {elapsed:.1f} 秒
- Commit: {commit_hash[:8] if commit_hash else "无"}

## API 契约
- 接口数: {len(plan.get('api_contract', {}).get('endpoints', [])) if isinstance(plan.get('api_contract'), dict) else 0}
- 数据模型: {len(plan.get('api_contract', {}).get('models', [])) if isinstance(plan.get('api_contract'), dict) else 0}

## 代码输出
- 前端文件: {fe_count}
- 后端文件: {be_count}

## 测试结果
- API 测试: {api_verdict}
- UI 测试: {ui_verdict}
- 代码审查: {review_verdict}

## 迭代修复
- 修复轮次: {iterate_result.get('rounds', 0)}
- 是否修复成功: {'是' if iterate_result.get('fixed') else '否'}
- 发现问题数: {iterate_result.get('issues_found', 0)}

## 文件列表
{file_list}
"""

    writer.write_report("dev-report", report)

    return report
