# DevEngine V1 迭代计划 — 代码落地 + 工具执行 + 迭代修复

## 项目路径
`D:\code\DevEngine\`

## 当前状态（MVP 已完成）
- `autogen_engine.py`（710 行）：6 Agent 并行对话 + 三时段路由 + 24/7 守护
- `config.py`（187 行）：5 厂 Provider 定义（实际用 MiMo + GLM）
- `.env`：API Keys 已配置
- **核心问题**：Agent 只输出文本，不写文件、不执行命令、不验证

## V1 目标
让 Agent 的输出**真正落地到磁盘**，实现：规划 → 编码 → 落地 → 验证 → 迭代修复

---

## 任务清单

### Task 1: 创建 `tools.py` — Agent 可调用的工具函数

**文件**: `D:\code\DevEngine\tools.py`

实现以下工具函数（普通 Python 函数，供 Agent 输出解析后调用）：

```python
def write_file(path: str, content: str) -> str:
    """将内容写入指定文件路径，自动创建目录"""

def read_file(path: str) -> str:
    """读取文件内容"""

def list_files(directory: str, pattern: str = "**/*") -> list[str]:
    """列出目录下匹配的文件"""

def run_command(cmd: str, cwd: str = None, timeout: int = 30) -> dict:
    """执行 shell 命令，返回 {stdout, stderr, returncode}"""

def parse_code_blocks(text: str) -> list[dict]:
    """从 Agent 输出的 markdown 中提取代码块
    返回 [{"language": "java", "filename": "UserController.java", "content": "..."}]
    解析规则：
    - ```java // UserController.java 这种格式提取文件名
    - ```vue // views/UserList.vue 这种格式提取文件名
    - ```typescript // api/user.ts 这种格式提取文件名
    - 如果没有文件名注释，根据 language 推断默认文件名
    """
```

### Task 2: 创建 `code_writer.py` — 代码落地引擎

**文件**: `D:\code\DevEngine\code_writer.py`

```python
class CodeWriter:
    """将 Agent 输出的代码写入项目目录"""

    def __init__(self, project_dir: str):
        """project_dir: 目标项目根目录，如 D:/code/TaskManager"""

    def write_agent_output(self, agent_name: str, output: str) -> list[str]:
        """解析 Agent 输出中的代码块，写入项目目录
        返回写入的文件路径列表"""

    def write_contract(self, contract: dict) -> str:
        """将 API 契约写入 docs/api-contract.md"""

    def write_plan(self, plan: dict) -> str:
        """将开发计划写入 docs/plans/plan.md"""

    def write_report(self, phase: str, content: str) -> str:
        """将测试/审查报告写入 docs/reports/"""
```

### Task 3: 重构 `autogen_engine.py` 的工作流阶段

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

**Phase 1 改造** (`phase_plan`):
- Planner 输出后，调用 `code_writer.write_contract()` 和 `code_writer.write_plan()`
- 将契约写入 `docs/api-contract.md`

**Phase 2 改造** (`phase_code_parallel`):
- 前后端 Agent 输出后，调用 `code_writer.write_agent_output()` 解析并写入文件
- 打印写入的文件列表：`📝 写入: src/main/java/com/example/controller/UserController.java`

**Phase 3 改造** (`phase_test_review_parallel`):
- 新增 `phase_validate`: 代码写入后执行基础验证
  - 检查写入文件是否存在且非空
  - 统计写入文件数、总代码行数

### Task 4: 新增 Phase 4 — 迭代修复循环

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

在 `run_dev()` 中 Phase 3 之后新增 Phase 4：

```python
async def phase_iterate(code: dict, tests: dict, api_contract: str, max_rounds: int = 2) -> dict:
    """Phase 4: 迭代修复循环
    - 解析测试报告和审查报告中的失败项
    - 如果有 FAIL，将失败信息 + 原始代码发给对应 Agent 修复
    - 修复后重新写入文件
    - 最多迭代 max_rounds 轮
    """
```

逻辑：
1. 解析 Phase 3 的测试报告，检查 `verdict: "PASS"` 还是 `"FAIL"`
2. 如果 FAIL：
   - 提取失败详情
   - 将失败信息 + 原代码发给 Coder Agent 修复
   - 修复后的代码重新写入
   - 再跑一轮测试
3. 如果 PASS 或达到最大轮次，退出循环

### Task 5: 新增 Phase 5 — Git 提交

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

```python
async def phase_commit(project_dir: str, requirement: str, files: list[str]) -> str:
    """Phase 5: Git 提交
    1. git add 写入的文件
    2. 自动生成 commit message（格式: feat: <需求摘要>）
    3. git commit
    返回 commit hash
    """
```

### Task 6: 新增 Phase 0 — 环境检查

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

在 `run_dev()` 最前面新增：

```python
async def phase_env_check(project_dir: str) -> dict:
    """Phase 0: 环境检查
    1. 检查 project_dir 是否存在
    2. 如果存在，扫描现有代码结构（目录树、技术栈检测）
    3. 如果不存在，创建基础目录结构
    4. 检查 git 状态
    返回 {"exists": bool, "tech_stack": str, "file_count": int}
    """
```

### Task 7: 更新 CLI — 新增 project_dir 参数

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

```
python autogen_engine.py run <requirement> [--project D:/code/TaskManager]
python autogen_engine.py submit <name> <desc> [--project D:/code/TaskManager]
```

- `--project` 指定目标项目目录（代码写到哪里）
- 不指定则默认 `D:/code/DevEngine/output/<task_name>/`

### Task 8: 更新 `run_dev()` 主流程

最终的 `run_dev()` 变成 6 个 Phase：

```
Phase 0: 环境检查（检测项目目录）
Phase 1: 规划（串行）→ 写入 docs/api-contract.md
Phase 2: 编码（并行）→ 写入 .java/.vue/.ts 文件
Phase 3: 验证（并行）→ 基于实际文件测试+审查
Phase 4: 迭代修复（循环）→ 失败则修复再验证
Phase 5: Git 提交 → 自动 commit
```

### Task 9: 清理废弃文件

删除以下不再需要的文件（这些是早期探索的遗留）：
- `crew_engine.py`（CrewAI 版，已废弃）
- `async_engine.py`（纯 asyncio 版，被 autogen_engine 替代）
- `models.py`（LangGraph 版的路由器，被 autogen_engine 内置）
- `runner.py`（LangGraph 版的守护进程）
- `workflow.py`（LangGraph 版的工作流）
- `requirements-crewai.txt`

更新 `requirements.txt` 为实际依赖。

### Task 10: 更新 README.md

重写 `README.md`，包含：
- V1 架构图（6 Phase）
- 快速开始
- CLI 命令说明
- 三时段路由策略表
- 目录结构说明

---

## 技术约束（Claude Code 必须遵守）

1. **Python 3.12**，虚拟环境用 `D:\code\python_venv\venv`
2. **pip 镜像**: 所有 pip install 必须加 `-i https://pypi.tuna.tsinghua.edu.cn/simple`
3. **不要动 config.py 和 .env** — Provider 配置和密钥已经调好了
4. **不要动 AGENT_CONFIG（角色+提示词+三时段路由）** — 这部分已验证通过
5. **保留 autogen_engine.py 的现有结构**（辅助函数前置、三时段 `_get_time_slot()`、`create_all_agents()` 等）
6. **新文件用 UTF-8 编码**
7. **代码中的注释用中文**

## 文件依赖关系

```
autogen_engine.py  →  tools.py（新）  →  code_writer.py（新）
                  →  config.py（不动）
                  →  .env（不动）
```

## 验收标准

V1 完成后，运行以下命令应该能看到代码真正写入磁盘：

```bash
cd D:\code\DevEngine
python autogen_engine.py run "开发一个用户CRUD模块" --project D:/code/TestUserCRUD

# 期望结果：
# 1. D:/code/TestUserCRUD/ 下生成了 .java, .vue, .ts 文件
# 2. docs/api-contract.md 存在
# 3. git commit 已自动完成
# 4. 控制台打印了写入的文件列表
```
