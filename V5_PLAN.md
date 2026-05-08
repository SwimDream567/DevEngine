# DevEngine V5 迭代计划 — 闭环修复 + Agent 状态隔离

## 项目路径
`D:\code\DevEngine\`

## V4 现状 & 核心不足

V4 端到端跑通（280 秒），26 文件，3928 行。Agent 文件化完成，自主工具调用基本可用。
但 Phase 4（迭代修复）是整个引擎最薄弱的环节：

### 问题 1：if/elif 只修一个方向
```python
if has_java_error:
    后端修
elif has_vue_error:
    前端修
else:
    前后端都修
```
前后端都编译失败时只修后端，前端被跳过。

### 问题 2：修复后没有重跑测试
修复完只调 `phase_validate`（编译检查），没有重新跑 API 测试和代码审查。
这意味着"编译通过但逻辑错误"的 bug 永远不会被修。

### 问题 3：Agent 状态没有隔离
`get_agent("backend_coder")` 返回缓存实例，编码和修复用的是同一个 Agent。
AutoGen Agent 有对话历史，第二次 `.run()` 受第一次上下文影响，导致修复效果差。

### 问题 4：测试不是真测试
- APITester：有 run_command 工具但服务器没跑起来，curl 全是连接失败
- UITester：没有浏览器，只能"想象"测试
- CodeReviewer：有时会输出工具调用 XML 而不是 JSON（MiMo 模型不稳定）

### 问题 5：编译失败信息传给 Agent 时被截断
编译错误可能有几千行，直接塞进 prompt 导致关键信息丢失。

---

## V5 核心改动：闭环修复 + 状态隔离

### 理想修复流程

```
Round 1:
  1. 收集所有错误（编译 + 测试 + 审查），分类为前端/后端
  2. 前后端并行修复（各自创建新 Agent 实例）
  3. 前后端并行重编译验证
  4. 如果编译通过，重跑测试
  5. 如果测试通过，重跑审查
  6. 全部通过 → 结束；否则 Round 2

Round 2:
  同上，但错误信息更精准（只有残留问题）
```

### V5 架构变化

```
V4:
  Phase 3a (编译) → Phase 3b (测试审查) → Phase 4 (if/elif 修一轮)

V5:
  Phase 3 (编译 + 测试 + 审查 全并行) → Phase 4 (分角色并行修复 + 完整重验证循环)
```

---

## V5 任务清单

### Task 1: Agent 状态隔离 — 每次修复创建新实例

**修改文件**: `autogen_engine.py`

问题：`_agents_cache` 导致修复时复用编码时的 Agent，对话历史污染。

方案：修复时 force_recreate=True，或者在 `phase_iterate` 内部直接调 `create_agent()`：

```python
# 编码阶段用缓存的 Agent
coding_agent = get_agent("backend_coder")

# 修复阶段用全新的 Agent（不缓存）
fix_agent = create_agent("backend_coder", force_fresh=True)
```

实现：
1. `create_agent` 增加 `force_fresh=False` 参数
2. `get_agent` 增加 `force_recreate=False` 参数
3. `phase_iterate` 中所有 Agent 创建用 `force_fresh=True`
4. 编码阶段仍然用缓存（同一 session 内不需要隔离）

### Task 2: Phase 4 重写 — 前后端并行修复

**修改文件**: `autogen_engine.py`

彻底重写 `phase_iterate`：

```python
async def phase_iterate(validation, tests, project_dir, writer, max_rounds=2):
    """Phase 4: 闭环迭代修复（V5 重写）"""
    
    for round_num in range(1, max_rounds + 1):
        # 1. 收集所有错误，分为前端/后端两类
        fe_issues = []
        be_issues = []
        
        # 编译错误分类
        build_errors = validation.get("build", {}).get("errors", [])
        for err in build_errors:
            if _is_frontend_error(err):
                fe_issues.append(err)
            else:
                be_issues.append(err)
        
        # 测试失败分类
        ...
        
        # 2. 前后端并行修复（用全新 Agent 实例）
        tasks = []
        if fe_issues:
            fe_agent = create_agent("frontend_coder", force_fresh=True)
            tasks.append(fe_agent.run(task=_build_fix_prompt(fe_issues, project_dir, "frontend")))
        if be_issues:
            be_agent = create_agent("backend_coder", force_fresh=True)
            tasks.append(be_agent.run(task=_build_fix_prompt(be_issues, project_dir, "backend")))
        
        if not tasks:
            return {"rounds": round_num - 1, "fixed": True}
        
        await asyncio.gather(*tasks)
        
        # 3. 重新编译验证
        validation = await phase_validate(project_dir, writer)
        
        # 4. 编译通过后重跑测试（如果有测试失败的话）
        if validation.get("build", {}).get("success"):
            # TODO: 重跑测试
            pass
        
        # 5. 全部通过
        if _all_pass(validation, tests):
            return {"rounds": round_num, "fixed": True}
    
    return {"rounds": max_rounds, "fixed": False}
```

关键改进：
- 前后端**并行**修复（不再是 if/elif）
- 编译错误按文件类型智能分类
- 修复后完整重验证

### Task 3: 编译错误智能分类

**修改文件**: `autogen_engine.py`

新增辅助函数：

```python
def _classify_build_errors(build_result: dict, project_dir: str) -> tuple[list, list]:
    """将编译错误分为前端/后端两类
    
    Returns:
        (frontend_errors, backend_errors)
    """
    errors = build_result.get("errors", [])
    fe_errors = []
    be_errors = []
    
    for err in errors:
        err_str = str(err).lower()
        if any(kw in err_str for kw in ["vue", ".ts", ".tsx", "vite", "webpack", "npm", "node_modules"]):
            fe_errors.append(err)
        elif any(kw in err_str for kw in ["java", ".xml", "maven", "pom", "spring"]):
            be_errors.append(err)
        else:
            # 无法分类，两边都传
            fe_errors.append(err)
            be_errors.append(err)
    
    return fe_errors, be_errors
```

### Task 4: 修复 prompt 优化 — 错误信息精准传递

**修改文件**: `autogen_engine.py`

问题：编译错误几千行直接塞 prompt，关键信息被淹没。

方案：错误信息预处理
1. 只保留 ERROR 级别日志（过滤 WARN/INFO）
2. 只保留前 50 行（最关键的错误在最前面）
3. 附带出错的文件路径列表（让 Agent 自己 read_file 看完整内容）

```python
def _build_fix_prompt(issues: list[str], project_dir: str, direction: str) -> str:
    """构建修复 prompt（V5：精准错误 + 引导 Agent 自主 read）"""
    
    # 精简错误信息
    concise_issues = []
    for issue in issues:
        lines = issue.splitlines()
        # 只保留包含 error/failed/exception 的行
        error_lines = [l for l in lines if any(kw in l.lower() for kw in ["error", "failed", "exception", "cannot"])]
        if error_lines:
            concise_issues.append("\n".join(error_lines[:30]))  # 最多 30 行
        else:
            concise_issues.append("\n".join(lines[:10]))  # 没有明确 error 的保留前 10 行
    
    issues_text = "\n\n".join(concise_issues)
    
    if direction == "frontend":
        return f"""前端构建失败，请修复。

项目目录：{project_dir}

错误信息（精简版，完整错误请自己 run_command 查看）：
{issues_text}

工作流程：
1. 用 run_command("npm run build 2>&1", cwd="{project_dir}") 查看完整错误
2. 用 read_file 读取出错的 .vue/.ts 文件
3. 用 write_file 修复代码
4. 用 run_command("npm run build", cwd="{project_dir}") 验证修复
5. 如果还有错误，重复上述步骤"""
    else:
        return f"""后端编译失败，请修复。

项目目录：{project_dir}

错误信息（精简版，完整错误请自己 run_command 查看）：
{issues_text}

工作流程：
1. 用 run_command("mvn compile 2>&1", cwd="{project_dir}") 查看完整错误
2. 用 read_file 读取出错的 .java 文件
3. 用 write_file 修复代码
4. 用 run_command("mvn compile", cwd="{project_dir}") 验证修复
5. 如果还有错误，重复上述步骤"""
```

### Task 5: Phase 3 合并 — 编译+测试+审查全并行

**修改文件**: `autogen_engine.py`

当前 Phase 3 是串行的：先编译（3a），再测试审查（3b）。
V5 合并为一个并行阶段：

```python
async def phase_validate_and_test(api_contract, code, project_dir, writer):
    """Phase 3: 编译 + 测试 + 审查 全并行（V5 合并）"""
    
    compile_task = _compile_check(project_dir)           # 编译检查
    api_task = get_agent("api_tester", force_fresh=True).run(...)   # API 测试
    ui_task = get_agent("ui_tester", force_fresh=True).run(...)     # UI 测试
    review_task = get_agent("reviewer", force_fresh=True).run(...)  # 代码审查
    
    compile_result, api_result, ui_result, review_result = await asyncio.gather(
        compile_task, api_task, ui_task, review_task
    )
    
    return {
        "build": compile_result,
        "api_test": api_result,
        "ui_test": ui_result,
        "review": review_result,
    }
```

好处：一次并行拿到所有结果，Phase 4 可以同时看到编译错误+测试失败+审查问题。

### Task 6: APITester 真测试 — 先启动再测

**修改文件**: `autogen_engine.py` + `agents/api_tester/system.md`

当前问题：后端没跑起来就 curl，全是连接失败。

方案：APITester 的 prompt 增加启动步骤

```
工作流程：
1. 用 read_file 读取 docs/api-contract.md
2. 用 run_command("mvn spring-boot:run &", cwd=项目目录) 尝试启动后端
3. 等待 5 秒（用 run_command("timeout 5") 或 ping 代替）
4. 用 run_command("curl -s http://localhost:8080/actuator/health") 检查是否启动成功
5. 如果启动成功，对每个接口执行 curl 测试
6. 如果启动失败，报告"后端启动失败，无法测试"
```

注意：如果端口被占用或启动失败，优雅降级为"模拟测试"模式。

### Task 7: run_dev() 流程简化

**修改文件**: `autogen_engine.py`

V5 的 `run_dev` 从 8 个 Phase 简化为 6 个：

```python
async def run_dev(requirement, project_dir=None):
    """V5 6 Phase 架构"""
    # Phase 0: 环境检查
    # Phase 1: 规划（Planner → API 契约）
    # Phase 2: 骨架 + 编码（Scaffold 串行 → Frontend/Backend 并行）
    # Phase 3: 全并行验证（编译 + 测试 + 审查）
    # Phase 4: 闭环修复（并行修复 → 重验证 → 重测试，最多 2 轮）
    # Phase 5: 提交 + 报告
```

变化：
- Phase 1.5（骨架）合并到 Phase 2 开头
- Phase 3a + 3b 合并为一个并行阶段
- Phase 5 + 5.5 合并

### Task 8: Agent 缓存清理 — force_recreate 参数

**修改文件**: `autogen_engine.py`

```python
def get_agent(key: str, force_recreate: bool = False) -> AssistantAgent:
    """获取或创建 Agent"""
    if force_recreate or key not in _agents_cache:
        _agents_cache[key] = create_agent(key)
    return _agents_cache[key]
```

所有编码阶段用默认缓存，所有修复/测试/审查阶段用 `force_recreate=True`。

### Task 9: 执行摘要增强 — 修复过程可视化

**修改文件**: `autogen_engine.py`

Phase 4 的输出增加更详细的信息：
- 每轮修复了哪些文件
- 修复前后的编译/测试对比
- Agent 调用了哪些工具（如果 AutoGen 支持日志）

### Task 10: 清理废弃代码

- 删除 `code_writer.py` 中的旧 parse_code_blocks 逻辑（V5 不再需要 markdown 解析 fallback？保留还是删除待定）
- 删除 `config.py` 中未使用的 `RouteConfig` 和 `PROMPTS`（这些是 V1 遗留）
- 更新 `README.md` 为 V5 文档

---

## 技术约束（必须遵守）

1. **Python 3.12**
2. **pip 镜像**: `-i https://pypi.tuna.tsinghua.edu.cn/simple`
3. **不动 `.env` 和 `config.py` 中的 Provider 配置**
4. **不动 `_get_time_slot()` 三时段逻辑**
5. **不动 `agents/` 目录下的 yaml/md 文件**（文件化后的 Agent 配置不由引擎修改）
6. **Agent 修复必须用全新实例**（`force_recreate=True`），防止对话历史污染
7. **工具函数不动**（tools.py 已完善，docstring 完整）
8. **run_command 的 timeout 不超过 60 秒**（修复阶段 Agent 不应卡住）
9. **代码注释用中文**

## V4 → V5 核心对比

| 维度 | V4 | V5 |
|------|----|----|
| 修复策略 | if/elif 选一个修 | **前后端并行修复** |
| 修复验证 | 只重编译 | **编译 + 测试 + 审查 完整重验证** |
| Agent 状态 | 缓存复用（对话污染） | **修复用新实例（隔离）** |
| 错误传递 | 截断原文塞 prompt | **智能分类 + 精简 + 引导 Agent 自主 read** |
| Phase 数量 | 8 个（0→1→1.5→2→3a→3b→4→5→5.5） | **6 个（0→1→2→3→4→5）** |
| API 测试 | curl 连接失败就报 PASS | **先启动后端再测，失败报 FAIL** |
| code_writer | 编码+修复都用 | **仅作为 fallback，编码以 Agent 自主为主** |

## 文件变更总结

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `autogen_engine.py` | **大改** | Phase 3/4 合并重写、Agent 隔离、prompt 优化 |
| `agents/api_tester/system.md` | 修改 | 增加启动后端再测试的流程 |
| `tools.py` | 不动 | — |
| `config.py` | 清理 | 删除未使用的 RouteConfig/PROMPTS |
| `code_writer.py` | 保留 | Fallback 角色不变 |

## 验收标准

```bash
cd D:\code\DevEngine
rm -rf D:/code/TestV5

# 1. agents 命令
python autogen_engine.py agents    # 7 个 Agent 显示正常

# 2. 端到端
python autogen_engine.py run "开发一个简单的用户管理CRUD模块" --project D:/code/TestV5

# 期望结果：
# 1. Phase 3 编译+测试+审查并行执行
# 2. 如果编译失败，Phase 4 前后端并行修复
# 3. 修复后完整重验证（编译+测试+审查）
# 4. 控制台输出修复过程详情（哪轮修了什么）
# 5. 最终编译通过率高于 V4
```

## 风险评估

1. **AutoGen Agent 的 `run()` 是否支持同一 Agent 多次调用？**
   - 答：支持，但会追加到对话历史。所以必须用 `force_recreate`。
   
2. **Agent `force_recreate` 会多消耗 Token 吗？**
   - 答：会的，每次新建 Agent 都要重新发送 system_message。但修复通常只需 1-2 轮，成本可控。

3. **APITester 启动后端的 `mvn spring-boot:run` 可能很慢？**
   - 答：是的，首次启动要下载依赖。可以用 `run_command` 的 timeout=60 限制，超时则降级为模拟测试。

4. **Phase 3 合并后，编译失败的信息能传给测试/审查 Agent 吗？**
   - 答：不需要。Phase 3 并行收集所有结果，Phase 4 统一分析后分发给修复 Agent。
