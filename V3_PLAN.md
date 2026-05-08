# DevEngine V3 迭代计划 — 项目骨架补全 + 编译验证闭环

## 项目路径
`D:\code\DevEngine\`

## V2 已完成 & 发现的问题

V2 端到端跑通（148.6 秒），15 个代码文件正确拆分落地。但项目**跑不起来**：

### 问题 1：缺少项目骨架文件（最关键）
生成的代码有业务逻辑但没有项目骨架，无法编译运行：
- 后端缺：`pom.xml`、`Application.java`（Spring Boot 启动类）
- 前端缺：`package.json`、`vite.config.ts`、`tsconfig.json`、`App.vue`、`main.ts`
- 缺少 `src/utils/request.ts`（前端 API 的 axios 封装）

### 问题 2：Phase 3 验证是"假验证"
现在只检查"文件是否存在且非空"，没有真正编译/构建。应该跑 `mvn compile` 或 `npm install && npm run build`。

### 问题 3：迭代修复没有编译错误信息
Phase 4 修复只基于审查报告，没有编译错误。如果代码有语法错误或类型错误，Agent 不知道。

---

## V3 任务清单

### Task 1: 新增 scaffold_agent — 项目骨架生成 Agent

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

在 `AGENT_CONFIG` 中新增第 7 个 Agent：

```python
"scaffold": {
    "name": "Scaffold",
    "providers": {
        "mimo_off_peak": {"provider_id": "mimo_std", "model": "mimo-v2-omni"},
        "glm_promo":     {"provider_id": "glm",     "model": "GLM-4.7"},
        "glm_peak":      {"provider_id": "glm",     "model": "GLM-4.7"},
    },
    "system_message": """你是项目脚手架生成专家。根据需求和技术栈，生成项目的骨架文件。

规则：
1. 每个文件用 ```语言 // 相对路径/文件名 ``` 格式输出
2. 必须输出以下文件（Spring Boot + Vue 3 技术栈）：

后端骨架：
```xml // pom.xml
...Spring Boot 3.x + MyBatis-Plus + MySQL 依赖...
```
```java // src/main/java/com/example/Application.java
...@SpringBootApplication 启动类...
```

前端骨架：
```json // package.json
...vue 3 + typescript + element-plus + axios + vite 依赖...
```
```typescript // vite.config.ts
...vue + element-plus 插件配置...
```
```json // tsconfig.json
...typescript 配置...
```
```vue // src/App.vue
...根组件，引入 TaskList...
```
```typescript // src/main.ts
...createApp + ElementPlus...
```
```typescript // src/utils/request.ts
...axios 实例封装，baseURL=/api...
```
```html // index.html
...Vite 入口 HTML...
```
```typescript // src/env.d.ts
...类型声明...
```
3. pom.xml 中的依赖版本必须是 2025-2026 年的稳定版本
4. package.json 中使用 Vue 3.4+、Element Plus 2.5+、Vite 5+
5. 不要输出多余说明文字，只输出代码块""",
    "description": "负责生成项目骨架文件",
},
```

### Task 2: 新增 Phase 1.5 — 骨架生成

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

在 Phase 1 和 Phase 2 之间插入新阶段：

```python
async def phase_scaffold(requirement: str, writer: CodeWriter) -> list[str]:
    """Phase 1.5: 生成项目骨架文件"""
    print("\n" + "=" * 60)
    print("🏗️  Phase 1.5: 项目骨架生成")
    print("=" * 60)

    scaffold = get_agent("scaffold")
    result = await scaffold.run(
        task=f"""请为以下需求生成 Spring Boot 3.x + Vue 3 + TypeScript + Element Plus 项目的完整骨架文件。

需求：{requirement}

要求：输出所有骨架文件（pom.xml, Application.java, package.json, vite.config.ts, tsconfig.json, App.vue, main.ts, request.ts, index.html, env.d.ts）。
每个文件用 ```语言 // 路径 ``` 格式。"""
    )

    text = _extract_result_text(result)
    files = writer.write_agent_output("Scaffold", text)
    print(f"\n  ✅ 骨架生成完成！写入 {len(files)} 个文件")
    return files
```

### Task 3: 更新 run_dev() 主流程 — 插入 Phase 1.5

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

```python
# Phase 1: 规划
plan = await phase_plan(requirement, writer)

# Phase 1.5: 骨架生成（新增）
scaffold_files = await phase_scaffold(requirement, writer)

# Phase 2: 编码并行（在骨架基础上写业务代码）
code = await phase_code_parallel(api_contract, requirement, writer)

# Phase 3+: 不变
```

同时更新 Banner 版本号为 V3。

### Task 4: 增强 Phase 3 — 真正的编译验证

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

重写 `phase_validate`，增加真正的编译检查：

```python
async def phase_validate(project_dir: str, writer: CodeWriter) -> dict:
    """Phase 3: 代码验证 — 基础检查 + 编译验证"""
    print("\n" + "=" * 60)
    print("✅ Phase 3: 代码验证")
    print("=" * 60)

    project_path = Path(project_dir)

    # 3a: 基础文件检查（保留原有逻辑）
    written_files = writer.get_written_files()
    valid = 0
    total_lines = 0
    for f in written_files:
        fp = Path(f)
        if fp.exists() and fp.stat().st_size > 0:
            valid += 1
            total_lines += len(fp.read_text(encoding='utf-8', errors='replace').splitlines())

    print(f"  📊 有效文件: {valid}/{len(written_files)}")
    print(f"  📊 总代码行数: {total_lines}")

    # 3b: 编译验证（新增）
    build_result = {"success": False, "errors": [], "tool": "none"}

    # 检测后端（Maven/Gradle）
    if (project_path / "pom.xml").exists():
        print("  🔨 检测到 Maven 项目，尝试编译...")
        result = run_command("mvn compile -q", cwd=project_dir, timeout=120)
        if result["returncode"] == 0:
            print("  ✅ Maven 编译成功！")
            build_result = {"success": True, "errors": [], "tool": "maven"}
        else:
            errors = result["stderr"][-2000:] if result["stderr"] else result["stdout"][-2000:]
            print(f"  ❌ Maven 编译失败: {errors[:200]}...")
            build_result = {"success": False, "errors": [errors], "tool": "maven"}

    # 检测前端（npm/vite）
    if (project_path / "package.json").exists():
        print("  🔨 检测到前端项目，尝试构建...")
        # 先 npm install
        install_result = run_command("npm install", cwd=project_dir, timeout=120)
        if install_result["returncode"] == 0:
            # 再 build
            build = run_command("npm run build", cwd=project_dir, timeout=60)
            if build["returncode"] == 0:
                print("  ✅ 前端构建成功！")
                build_result = {"success": True, "errors": [], "tool": "npm"}
            else:
                errors = build["stderr"][-2000:] if build["stderr"] else build["stdout"][-2000:]
                print(f"  ❌ 前端构建失败: {errors[:200]}...")
                build_result = {"success": False, "errors": [errors], "tool": "npm"}
        else:
            print(f"  ⚠️ npm install 失败，跳过前端构建")

    return {
        "valid_files": valid,
        "total_files": len(written_files),
        "total_lines": total_lines,
        "build": build_result,
    }
```

### Task 5: 增强 Phase 4 — 基于编译错误的迭代修复

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

修改 `phase_iterate`，将编译错误也纳入修复逻辑：

```python
async def phase_iterate(code, tests, api_contract, writer, validation=None, max_rounds=2):
    """Phase 4: 迭代修复循环 — 基于编译错误 + 审查报告"""

    # 收集所有需要修复的问题
    issues = []

    # 4a: 编译错误（最高优先级）
    if validation and validation.get("build", {}).get("errors"):
        for err in validation["build"]["errors"]:
            issues.append(f"【编译错误】\n{err}")

    # 4b: 审查报告
    review_text = tests.get("review", "")
    if "FAIL" in review_text or "NEEDS_REVIEW" in review_text:
        issues.append(f"【审查问题】\n{review_text[:2000]}")

    if not issues:
        print("  ✅ 所有检查通过，无需修复")
        return {"fixed": False, "rounds": 0, "issues_found": 0}

    # 读取磁盘上的实际文件
    actual_code = _read_code_files(writer.get_written_files())

    # 发给修复 Agent
    fix_prompt = f"""请修复以下代码中的问题。

## 当前文件内容
{_format_files_for_prompt(actual_code)}

## 需要修复的问题
{chr(10).join(issues)}

请输出修复后的完整代码，每个文件用 ```语言 // 路径 ``` 格式。
只输出需要修改的文件，不需要修改的文件不要输出。"""

    # 调用 backend_coder 修复（它最擅长改 Java 代码）
    # 如果有前端编译错误，调用 frontend_coder 修复
    ...
```

### Task 6: 新增辅助函数 — 读取代码文件

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

```python
def _read_code_files(file_paths: list[str], max_total: int = 12000) -> dict:
    """读取磁盘上的代码文件内容
    file_paths: 文件路径列表
    max_total: 最大总字符数
    """
    from tools import read_file
    result = {}
    total = 0
    for f in file_paths:
        if total >= max_total:
            break
        if any(f.endswith(ext) for ext in ('.java', '.vue', '.ts', '.js', '.yml', '.xml', '.json')):
            content = read_file(f)
            if not content.startswith("❌"):
                result[f] = content
                total += len(content)
    return result
```

### Task 7: 更新执行摘要打印

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

在最终的执行摘要中增加编译结果：

```python
print(f"""
  📊 执行摘要:
  ├─ Phase 0   (环境):   ✅ 项目目录检测完成
  ├─ Phase 1   (规划):   ✅ Planner 完成
  ├─ Phase 1.5 (骨架):   ✅ 骨架文件生成
  ├─ Phase 2   (编码):   ✅ Frontend + Backend 并行
  ├─ Phase 3   (验证):   {"✅ 编译通过" if validation["build"]["success"] else "⚠️ 编译失败"}
  ├─ Phase 4   (修复):   {"✅ " + str(iterate_result['rounds']) + " 轮修复" if iterate_result['fixed'] else "⏭️ 无需修复"}
  ├─ Phase 5   (提交):   ✅ Git commit {commit_hash[:8] if commit_hash else "跳过"}
  └─ Phase 5.5 (报告):   ✅ 开发报告已生成
""")
```

### Task 8: 更新 agents 命令显示 — 新增 Scaffold Agent

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

CLI 的 `agents` 命令自动从 AGENT_CONFIG 读取，新增 scaffold 后会自动显示 7 行。

### Task 9: 更新 README.md

**修改文件**: `D:\code\DevEngine\README.md`

更新为 V3 版本，包括：
- 7 Agent 架构图
- Phase 1.5 骨架生成说明
- 编译验证流程
- V1 → V2 → V3 变更日志

### Task 10: 前端 Agent 提示词补全 — 增加缺失依赖文件

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

修改 `frontend_coder` 的 system_message，增加一条规则：

```
8. 如果项目中已有骨架文件（package.json, vite.config.ts），你的代码必须与之兼容。
   import 路径使用 @/ 别名（已在 vite.config.ts 中配置）。
```

---

## 技术约束（Claude Code 必须遵守）

1. **Python 3.12**，虚拟环境 `D:\code\python_venv\venv`
2. **pip 镜像**: `-i https://pypi.tuna.tsinghua.edu.cn/simple`
3. **不动 config.py 和 .env**
4. **不动 `_get_time_slot()` 三时段逻辑**
5. **不动 AGENT_CONFIG 中已有的 6 个 Agent 的 providers 路由配置**
6. **只新增 scaffold Agent，不改其他 Agent 的 providers**
7. **代码注释用中文**
8. **编译验证用 subprocess，不要安装 Maven/npm 到系统**
   - 如果项目目录下没有 pom.xml 或 package.json，跳过编译（正常情况 scaffold 会生成）
   - Maven 编译可能需要网络下载依赖，timeout 设 120 秒
   - npm install 可能需要网络，timeout 设 120 秒

## 文件变更总结

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `autogen_engine.py` | 修改 | 新增 scaffold Agent + Phase 1.5 + 编译验证 + 编译错误修复 + 辅助函数 |
| `tools.py` | 不动 | — |
| `code_writer.py` | 不动 | — |
| `README.md` | 重写 | V3 文档 |

## 验收标准

```bash
cd D:\code\DevEngine
rm -rf D:/code/TestV3
python autogen_engine.py run "开发一个任务管理模块" --project D:/code/TestV3

# 期望结果：
# 1. D:/code/TestV3/ 下有 pom.xml + package.json + Application.java（骨架完整）
# 2. 后端代码总行数 ≥ 500，前端 ≥ 300
# 3. Phase 3 显示编译结果（成功或失败+错误信息）
# 4. 如果编译失败，Phase 4 基于编译错误修复
# 5. 最终 git commit + 开发报告
```

## 注意事项

- 本机可能没有全局安装 Maven。如果 `mvn` 命令不存在，编译步骤应优雅跳过，打印 "⚠️ 未检测到 mvn，跳过后端编译验证"
- 本机有 Node.js 24.9.0（系统 PATH），npm 可用
- 如果 npm install 因为网络问题失败，不要卡住，timeout 后跳过
