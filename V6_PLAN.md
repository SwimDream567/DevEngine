# DevEngine V6 迭代计划 — 项目感知 + 增量开发

## 项目路径
`D:\code\DevEngine\`

## V5 现状 & 核心不足

V5 端到端跑通（292 秒），闭环修复生效（后端编译从 ❌ 修到 ✅），Agent 状态隔离完成。
但引擎是**瞎子**——不看项目里已有什么代码，每次都从零开始生成。

### 问题 1：env_info 采集后被遗忘

```python
env_info = await phase_env_check(project_dir)   # 采集了项目信息
plan = await phase_plan(requirement, writer)     # ❌ 没传 env_info
code = await phase_code_parallel(...)            # ❌ 没传 env_info
```

Phase 0 花力气检测了技术栈、文件数、git 状态，但这些信息**没有传递给任何后续 Phase**。

### 问题 2：每次从零生成

即使项目目录里已有完整的 Spring Boot + Vue 项目（pom.xml、10 个 Java 文件、5 个 Vue 组件），
引擎仍然会让 Scaffold 重新生成所有骨架文件，让 Coder 重新生成所有业务代码。

结果：新文件覆盖旧文件，已有代码白写了。

### 问题 3：不了解已有代码风格

项目里已有 `Result<T>` 统一响应格式，但 Agent 不知道，又造了一个 `ApiResponse`。
项目里已有 `BaseController`，但 Agent 不知道，新 Controller 没继承它。

### 问题 4：Scaffold 不可跳过

已有 pom.xml 的项目不需要再生成骨架，但 Phase 1.5 无条件执行。
生成的新 pom.xml 覆盖已有 pom.xml，丢失已有的依赖配置。

---

## V6 核心改动：项目感知 + 增量开发

### 理念变化

```
V1-V5: "给我一个需求，我从零给你造一个项目"
V6:    "给我一个需求，我先看懂你项目，再在已有基础上增量开发"
```

### 项目感知三要素

1. **结构感知**：目录树、文件列表、技术栈
2. **代码感知**：关键文件内容摘要（已有的 Entity/Controller/Service/配置）
3. **风格感知**：命名规范、代码组织方式、复用的工具类

---

## V6 任务清单

### Task 1: Phase 0 增强 — 项目上下文采集器

**修改文件**: `autogen_engine.py`

重写 `phase_env_check`，返回完整的项目上下文：

```python
@dataclass
class ProjectContext:
    """项目上下文（V6 核心数据结构）"""
    # 基础信息
    project_dir: str
    is_new_project: bool                    # True = 空项目，False = 已有代码
    tech_stack: list[str]                   # ["Spring Boot", "Vue", "TypeScript"]
    file_count: int
    git_status: str

    # 结构感知
    directory_tree: str                     # tree 命令输出（或递归 ls）
    existing_files: dict[str, int]          # {"src/main/java/.../User.java": 85, ...} 文件→行数

    # 代码感知（关键文件内容摘要）
    key_files: dict[str, str]               # {"pom.xml": "<内容>", "application.yml": "<内容>"}
    existing_entities: list[str]            # ["User", "Order"] — 已有的 Entity 类名
    existing_controllers: list[str]         # ["UserController"] — 已有的 Controller
    existing_services: list[str]            # ["UserService"] — 已有的 Service
    existing_vue_components: list[str]      # ["UserList.vue"] — 已有的 Vue 组件

    # 风格感知
    response_format: str | None             # "Result<T>" 或 "ApiResponse" 或 None
    base_controller: str | None             # "BaseController" 或 None
    package_name: str | None                # "com.example" 从已有 Java 文件推断

    # Git 历史
    recent_commits: list[str]               # 最近 5 条 commit message


async def phase_env_check(project_dir: str) -> ProjectContext:
    """Phase 0: 项目上下文采集（V6 重写）"""
    project_path = Path(project_dir)

    # 1. 基础检测
    is_new = not project_path.exists() or not any(project_path.iterdir())

    # 2. 目录树
    tree = _get_directory_tree(project_dir)

    # 3. 技术栈检测
    tech_stack = _detect_tech_stack(project_dir)

    # 4. 关键文件内容
    key_files = _read_key_files(project_dir, tech_stack)

    # 5. 已有代码扫描
    existing_entities = _scan_java_classes(project_dir, "entity")
    existing_controllers = _scan_java_classes(project_dir, "controller")
    existing_services = _scan_java_classes(project_dir, "service")
    existing_vue_components = _scan_vue_components(project_dir)

    # 6. 风格检测
    response_format = _detect_response_format(project_dir)
    base_controller = _detect_base_class(project_dir, "Controller")
    package_name = _detect_package_name(project_dir)

    # 7. Git 历史
    recent_commits = _get_recent_commits(project_dir)

    return ProjectContext(
        project_dir=project_dir,
        is_new_project=is_new,
        tech_stack=tech_stack,
        ...
    )
```

### Task 2: 上下文传递 — 所有 Phase 都接收 ProjectContext

**修改文件**: `autogen_engine.py`

```python
async def run_dev(requirement, project_dir=None):
    # Phase 0: 采集上下文
    ctx = await phase_env_check(project_dir)

    # Phase 1: 规划 — 传入上下文
    plan = await phase_plan(requirement, writer, ctx)

    # Phase 2: 骨架 + 编码 — 传入上下文
    scaffold_files = await phase_scaffold(requirement, writer, ctx)
    code = await phase_code_parallel(api_contract, requirement, writer, ctx)

    # Phase 3-5: 同上
    ...
```

每个 Phase 函数签名增加 `ctx: ProjectContext` 参数。

### Task 3: Phase 1 增强 — Planner 基于现有项目规划

**修改文件**: `autogen_engine.py` + `agents/planner/system.md`

Planner 的 prompt 增加项目上下文：

```python
async def phase_plan(requirement, writer, ctx):
    planner = get_agent("planner")

    # 构建项目上下文描述
    context_desc = ""
    if not ctx.is_new_project:
        context_desc = f"""
## 项目现状（必须阅读）

技术栈: {', '.join(ctx.tech_stack)}
目录结构:
{ctx.directory_tree}

已有的 Entity: {', '.join(ctx.existing_entities) or '无'}
已有的 Controller: {', '.join(ctx.existing_controllers) or '无'}
已有的 Service: {', '.join(ctx.existing_services) or '无'}
已有的 Vue 组件: {', '.join(ctx.existing_vue_components) or '无'}

统一响应格式: {ctx.response_format or '未检测到'}
包名: {ctx.package_name or 'com.example'}

重要：
- 只规划【新增】的接口和模型，不要重复已有的
- 新接口应与已有接口风格保持一致
- 如果需求已由现有代码实现，指出哪些已完成、哪些需要补充
"""

    result = await planner.run(
        task=f"""请分析以下需求，输出开发计划。

{context_desc}

需求：{requirement}

请以 JSON 格式输出..."""
    )
```

### Task 4: Phase 1.5 增强 — Scaffold 智能跳过/增量

**修改文件**: `autogen_engine.py` + `agents/scaffold/system.md`

```python
async def phase_scaffold(requirement, writer, ctx):
    """Phase 1.5: 骨架生成（V6：智能跳过已有文件）"""

    if not ctx.is_new_project:
        # 已有项目：检查缺什么骨架文件
        missing = _detect_missing_skeleton(ctx)
        if not missing:
            print("  ✅ 项目骨架完整，跳过 Scaffold")
            return []
        else:
            print(f"  📋 缺少骨架文件: {', '.join(missing)}")
            # 只生成缺失的骨架文件
            scaffold = get_agent("scaffold")
            result = await scaffold.run(
                task=f"""项目已有骨架，只需补充缺失文件。

项目目录：{ctx.project_dir}
目录结构：
{ctx.directory_tree}

已有的骨架文件（不要覆盖）：
{chr(10).join(f'- {f}' for f in ctx.key_files.keys())}

需要补充的文件：{', '.join(missing)}

只生成缺失的文件，用 write_file 写入。"""
            )
    else:
        # 新项目：生成完整骨架
        ...  # 同 V5 逻辑
```

### Task 5: Phase 2 增强 — Coder 读取现有代码后增量开发

**修改文件**: `autogen_engine.py` + `agents/frontend_coder/system.md` + `agents/backend_coder/system.md`

```python
async def phase_code_parallel(api_contract, requirement, writer, ctx):
    """Phase 2: 增量开发（V6：基于现有代码）"""

    if not ctx.is_new_project:
        # 已有项目：构建增量上下文
        existing_summary = _build_existing_code_summary(ctx)

        fe_task = get_agent("frontend_coder").run(
            task=f"""请在已有项目基础上增量开发前端代码。

需求：{requirement}
项目目录：{ctx.project_dir}

## 已有项目上下文
{existing_summary}

## API 契约
请用 read_file 读取 {ctx.project_dir}/docs/api-contract.md

重要：
- 先用 list_directory 查看已有文件
- 用 read_file 读取已有的 .vue/.ts 文件了解现有风格
- 只新增或修改必要的文件，不要重写已有文件
- 保持与现有代码的命名风格一致"""
        )

        be_task = get_agent("backend_coder").run(
            task=f"""请在已有项目基础上增量开发后端代码。

需求：{requirement}
项目目录：{ctx.project_dir}

## 已有项目上下文
{existing_summary}

## API 契约
请用 read_file 读取 {ctx.project_dir}/docs/api-contract.md

重要：
- 先用 list_directory 查看已有文件
- 用 read_file 读取已有的 Entity/Controller/Service 了解现有模式
- 复用已有的 {ctx.response_format or '统一响应格式'}
- 新代码放在 {ctx.package_name or 'com.example'} 包下
- 只新增文件，不要覆盖已有代码"""
        )
    else:
        # 新项目：同 V5 逻辑
        ...
```

### Task 6: 项目上下文扫描辅助函数

**修改文件**: `autogen_engine.py`

新增以下扫描函数：

```python
def _get_directory_tree(project_dir: str, max_depth: int = 3) -> str:
    """获取目录树（排除 node_modules/target/.git）"""
    # 用 run_command("tree /F /A") 或递归 os.walk
    # 返回格式化的目录树字符串

def _read_key_files(project_dir: str, tech_stack: list) -> dict[str, str]:
    """读取关键配置文件内容"""
    key_files = {}
    candidates = ["pom.xml", "package.json", "application.yml", "vite.config.ts"]
    for name in candidates:
        path = Path(project_dir) / name
        if path.exists():
            content = path.read_text(encoding="utf-8", errors="replace")
            key_files[name] = content[:3000]  # 最多 3000 字符
    return key_files

def _scan_java_classes(project_dir: str, layer: str) -> list[str]:
    """扫描 Java 项目中已有的类"""
    # 搜索 src/main/java/**/{layer}/*.java
    # 提取类名（不含 .java 后缀）
    # 例如 ["User", "Order"]

def _scan_vue_components(project_dir: str) -> list[str]:
    """扫描已有的 Vue 组件"""
    # 搜索 src/**/*.vue

def _detect_response_format(project_dir: str) -> str | None:
    """检测统一响应格式类名"""
    # 搜索包含 "class Result" 或 "class ApiResponse" 或 "class R<" 的 Java 文件
    # 返回类名

def _detect_package_name(project_dir: str) -> str | None:
    """检测 Java 包名"""
    # 从已有的 Java 文件中提取 package 声明
    # 例如 "package com.example.demo" → "com.example.demo"

def _detect_missing_skeleton(ctx: ProjectContext) -> list[str]:
    """检测缺失的骨架文件"""
    expected = {
        "Spring Boot": ["pom.xml", "src/main/resources/application.yml"],
        "Vue": ["package.json", "vite.config.ts", "index.html"],
    }
    missing = []
    for tech in ctx.tech_stack:
        for file in expected.get(tech, []):
            if not (Path(ctx.project_dir) / file).exists():
                missing.append(file)
    return missing

def _build_existing_code_summary(ctx: ProjectContext) -> str:
    """构建已有代码摘要（传给 Agent 的上下文）"""
    summary_parts = []
    summary_parts.append(f"技术栈: {', '.join(ctx.tech_stack)}")
    summary_parts.append(f"目录结构:\n{ctx.directory_tree}")

    if ctx.existing_entities:
        summary_parts.append(f"已有 Entity: {', '.join(ctx.existing_entities)}")
    if ctx.existing_controllers:
        summary_parts.append(f"已有 Controller: {', '.join(ctx.existing_controllers)}")
    if ctx.existing_services:
        summary_parts.append(f"已有 Service: {', '.join(ctx.existing_services)}")
    if ctx.existing_vue_components:
        summary_parts.append(f"已有 Vue 组件: {', '.join(ctx.existing_vue_components)}")
    if ctx.response_format:
        summary_parts.append(f"统一响应格式: {ctx.response_format}")
    if ctx.package_name:
        summary_parts.append(f"包名: {ctx.package_name}")

    # 关键文件摘要
    if ctx.key_files:
        summary_parts.append("关键配置文件:")
        for name, content in ctx.key_files.items():
            summary_parts.append(f"  {name}:\n{content[:500]}")

    return "\n\n".join(summary_parts)

def _get_recent_commits(project_dir: str, count: int = 5) -> list[str]:
    """获取最近的 git commit"""
    result = run_command(f"git log --oneline -{count}", cwd=project_dir, timeout=5)
    if result["returncode"] == 0:
        return result["stdout"].strip().splitlines()
    return []
```

### Task 7: run_dev() 传递上下文到所有 Phase

**修改文件**: `autogen_engine.py`

```python
async def run_dev(requirement, project_dir=None):
    """V6 6 Phase 架构（项目感知）"""
    # Phase 0: 上下文采集
    ctx = await phase_env_check(project_dir)

    if ctx.is_new_project:
        print("  🆕 新项目，将从零开始")
    else:
        print(f"  📂 已有项目: {ctx.tech_stack}, {ctx.file_count} 个文件")
        if ctx.existing_entities:
            print(f"  📋 已有: Entity {ctx.existing_entities}")
        if ctx.existing_controllers:
            print(f"  📋 已有: Controller {ctx.existing_controllers}")

    # Phase 1-5 全部传入 ctx
    plan = await phase_plan(requirement, writer, ctx)
    scaffold_files = await phase_scaffold(requirement, writer, ctx)
    code = await phase_code_parallel(api_contract, requirement, writer, ctx)
    validation = await phase_validate_and_test(api_contract, code, project_dir, writer, ctx)
    iterate_result = await phase_iterate(validation, tests, api_contract, project_dir, writer, ctx)
    ...
```

### Task 8: Phase 3 增强 — 验证时感知已有文件

**修改文件**: `autogen_engine.py`

`phase_validate` 增加增量文件统计：
- "已有文件: 12 个（未修改）"
- "新增文件: 5 个"
- "修改文件: 3 个"

通过 git diff 统计：
```python
def _count_file_changes(project_dir: str) -> dict:
    """统计文件变更"""
    result = run_command("git diff --name-only HEAD", cwd=project_dir, timeout=5)
    modified = result["stdout"].strip().splitlines() if result["returncode"] == 0 else []
    result2 = run_command("git ls-files --others --exclude-standard", cwd=project_dir, timeout=5)
    new_files = result2["stdout"].strip().splitlines() if result2["returncode"] == 0 else []
    return {"modified": modified, "new": new_files}
```

### Task 9: 执行摘要增强 — 区分新项目/增量项目

**修改文件**: `autogen_engine.py`

```python
# 输出总结
if ctx.is_new_project:
    print("  🆕 新建项目")
else:
    print(f"  📂 增量开发: +{new_count} 新文件, ~{modified_count} 修改文件")
```

### Task 10: 更新 README.md + agents/ 提示词

- `README.md` 更新为 V6 文档
- `agents/planner/system.md` 增加"基于现有项目规划"的指引
- `agents/backend_coder/system.md` 增加"读取现有代码风格后开发"的指引
- `agents/frontend_coder/system.md` 同上

---

## 技术约束（必须遵守）

1. **Python 3.12**
2. **pip 镜像**: `-i https://pypi.tuna.tsinghua.edu.cn/simple`
3. **不动 `.env` 和 `config.py`**
4. **不动 `_get_time_slot()` 三时段逻辑**
5. **不动 `agents/` 中的模型路由**（yaml 中的 providers 不改）
6. **`_scan_*` 辅助函数要有性能意识**：大项目不要读所有文件，只读关键层（entity/controller/service/vue）
7. **key_files 内容要有长度限制**：单个文件最多 3000 字符，避免 prompt 爆炸
8. **代码注释用中文**

## V5 → V6 核心对比

| 维度 | V5 | V6 |
|------|----|----|
| 项目感知 | 无（每次从零开始） | **完整上下文采集（结构+代码+风格）** |
| 增量开发 | 不支持 | **检测已有代码，只新增/修改必要的文件** |
| 骨架生成 | 无条件执行 | **智能跳过（已有骨架不覆盖）** |
| Planner | 只看需求 | **看需求 + 项目现状，只规划增量部分** |
| Coder | 生成所有文件 | **读取现有风格，复用已有工具类，增量写入** |
| 上下文传递 | env_info 采集后遗忘 | **ProjectContext 贯穿所有 Phase** |
| 文件变更统计 | 无 | **新增 N 个，修改 M 个（基于 git diff）** |

## 文件变更总结

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `autogen_engine.py` | **大改** | Phase 0 重写、所有 Phase 加 ctx 参数、新增 10+ 扫描函数 |
| `agents/planner/system.md` | 修改 | 增加"基于现有项目规划" |
| `agents/backend_coder/system.md` | 修改 | 增加"读取现有代码风格" |
| `agents/frontend_coder/system.md` | 修改 | 同上 |
| `tools.py` | 不动 | — |
| `config.py` | 不动 | — |

## 验收标准

```bash
cd D:\code\DevEngine

# 测试 1: 新项目（应该和 V5 行为一致）
rm -rf D:/code/TestV6_new
python autogen_engine.py run "开发一个用户管理CRUD" --project D:/code/TestV6_new
# 期望: 正常从零生成

# 测试 2: 增量项目（核心测试）
# 先用 V6 创建基础项目
python autogen_engine.py run "开发一个用户管理CRUD" --project D:/code/TestV6_inc
# 然后在已有项目上增量开发
python autogen_engine.py run "在用户管理基础上增加订单管理功能" --project D:/code/TestV6_inc
# 期望:
#   Phase 0 显示 "已有项目: Spring Boot + Vue, X 个文件"
#   Phase 1.5 跳过骨架生成
#   Phase 1 只规划订单相关的 API（不重复用户 API）
#   Phase 2 Coder 读取已有的 Result<T>/BaseController 并复用
#   最终: 新增 Order 相关文件，不覆盖 User 相关文件

# 测试 3: agents 命令
python autogen_engine.py agents    # 7 个 Agent 显示正常
```

## 风险评估

1. **项目上下文太大导致 prompt 爆炸？**
   - 方案：key_files 每个文件限制 3000 字符，目录树限制深度 3，只摘要不全文。
   - 如果项目很大（>50 个 Java 文件），只读取 entity/controller/service 层的类名列表。

2. **已有代码的 Agent 会用 write_file 覆盖？**
   - 方案：prompt 中强调"只新增文件，不要覆盖已有文件"。
   - 如果必须修改已有文件，明确列出文件路径让 Agent 用 read_file 先读再改。

3. **增量模式下 Scaffold 和 Coder 可能冲突？**
   - 方案：Phase 1.5 先检测缺失骨架，只补缺；Phase 2 Coder 知道骨架已有哪些文件。

4. **git diff 在新仓库（只有 1 个 commit）上可能不准？**
   - 方案：用 `git ls-files` 检测已追踪文件，`git ls-files --others` 检测未追踪文件。
