# DevEngine V4 迭代计划 — Agent 自主工具调用

## 项目路径
`D:\code\DevEngine\`

## V3 现状 & 核心不足

V3 端到端跑通（173.5 秒），37 个文件，骨架完整。但存在根本性的架构问题：

### 问题 1：Agent 没有自主工具调用能力（最核心）
所有 Agent 都是"纯文本生成器"。工具调用由引擎代码硬编码在固定位置：
- Agent 输出文本 → 引擎解析代码块 → 引擎调 write_file（Agent 不知道是否成功）
- Phase 3 引擎固定跑 mvn compile（Agent 无法决定何时编译）
- Agent 无法读自己写的文件、无法跑命令看结果、无法自主修复

**V3 模式**：Agent 说话 → 引擎做事 → Agent 不知道结果
**V4 目标**：Agent 说话 → 自己做事 → 看到结果 → 继续做事

### 问题 2：APITester 是"假测试"
APITester 只是让 LLM 生成测试用例文本，没有真正执行 curl 命令。
真正的测试应该：Agent 自己调 run_command("curl http://localhost:8080/api/users") → 看到返回 → 判断通过/失败。

### 问题 3：CodeReviewer 审查的是截断文本
Phase 3 传给 Reviewer 的是 code["frontend"][:3000] 截断文本，
而不是磁盘上的实际文件。Reviewer 看到的是不完整的代码，审查结论不可靠。

### 问题 4：编译失败没有真正闭环
Phase 3 检测到编译失败，但 Phase 4 没有把编译错误信息传给修复 Agent。
编译错误和审查报告是分离的，不是闭环。

---

## V4 核心改动：给 Agent 注册 tools

AutoGen 0.10 的 `AssistantAgent` 原生支持 tools 参数：
```python
agent = AssistantAgent(
    name="BackendCoder",
    model_client=client,
    tools=[write_file, read_file, run_command, list_files],
    reflect_on_tool_use=True,  # 工具执行后让 Agent 看到结果
)
```
Agent 在推理过程中会自主决定调用哪个工具、传什么参数、看到结果后怎么继续。

---

## V4 任务清单

### Task 1: 扩展 tools.py — 新增 Agent 可用的工具函数

**修改文件**: `D:\code\DevEngine\tools.py`

新增以下工具函数（必须有完整的类型标注和 docstring，AutoGen 依赖这些生成 tool schema）：

```python
def list_directory(path: str, pattern: str = "*.java") -> str:
    """列出目录下匹配的文件，返回文件列表字符串。
    
    Args:
        path: 目录路径
        pattern: glob 模式，如 '*.java' 或 '**/*.vue'
    
    Returns:
        文件列表，每行一个文件路径
    """

def file_exists(path: str) -> str:
    """检查文件是否存在。
    
    Args:
        path: 文件路径
    
    Returns:
        "存在" 或 "不存在"
    """

def append_file(path: str, content: str) -> str:
    """向文件追加内容（不覆盖）。
    
    Args:
        path: 文件路径
        content: 要追加的内容
    
    Returns:
        操作结果
    """

def search_in_file(path: str, keyword: str) -> str:
    """在文件中搜索关键词，返回匹配行。
    
    Args:
        path: 文件路径
        keyword: 搜索关键词
    
    Returns:
        匹配的行内容（最多返回 50 行）
    """
```

同时确保现有函数的 **docstring 完整**（AutoGen 用 docstring 生成 tool description 给 LLM 看）：
- `write_file`: 已有 ✅
- `read_file`: 已有 ✅
- `run_command`: 已有 ✅
- `list_files`: 已有但参数名可能冲突，确认 docstring

### Task 2: 重写 create_agent — 按角色注册不同工具集

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

重写 `create_agent` 函数，根据角色注册不同的工具集：

```python
# 角色对应的工具集
ROLE_TOOLS = {
    "planner": [],                    # Planner 不需要工具，只输出 JSON
    "frontend_coder": [write_file, read_file, list_directory, file_exists, run_command],
    "backend_coder":  [write_file, read_file, list_directory, file_exists, run_command],
    "scaffold":       [write_file, read_file, file_exists],   # 只需要写文件
    "api_tester":     [run_command, read_file],                # 需要 curl + 读契约
    "ui_tester":      [run_command, read_file],                # 需要跑测试脚本
    "reviewer":       [read_file, list_directory, search_in_file],  # 只读不写
}

def create_agent(agent_key: str, time_slot: str | None = None) -> AssistantAgent:
    config = AGENT_CONFIG[agent_key]
    slot = time_slot or _get_time_slot()
    route = config["providers"][slot]
    provider = PROVIDERS.get(route["provider_id"])
    client = create_llm_client(route["provider_id"], route["model"])

    tools = ROLE_TOOLS.get(agent_key, [])

    return AssistantAgent(
        name=config["name"],
        model_client=client,
        system_message=config["system_message"],
        description=config["description"],
        tools=tools,
        reflect_on_tool_use=True,     # 🔑 Agent 看到工具执行结果后继续推理
        max_tool_iterations=5,         # 最多连续调 5 次工具
    )
```

### Task 3: 更新 BackendCoder 提示词 — 引导使用工具

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

BackendCoder 的 system_message 增加工具使用指引：

```
你是高级后端工程师，精通 Spring Boot 3.x + MyBatis-Plus。

你有以下工具可用：
- write_file(path, content): 写文件到磁盘
- read_file(path): 读取文件内容
- list_directory(path, pattern): 列出目录文件
- file_exists(path): 检查文件是否存在
- run_command(cmd, cwd, timeout): 执行 shell 命令

工作流程：
1. 先用 read_file 读取 docs/api-contract.md 了解 API 契约
2. 用 list_directory 查看项目现有文件结构
3. 逐个用 write_file 写入代码文件
4. 写完后用 run_command("mvn compile") 验证编译是否通过
5. 如果编译失败，分析错误信息，修复代码，重新编译

代码格式要求：
- 每个文件用 write_file 直接写入，路径如 src/main/java/com/example/controller/UserController.java
- 不需要 markdown 代码块包裹，直接写代码内容
```

### Task 4: 更新 FrontendCoder 提示词 — 引导使用工具

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

类似 BackendCoder，增加工具使用指引：

```
工作流程：
1. 先用 read_file 读取 docs/api-contract.md
2. 用 list_directory 查看项目现有文件
3. 逐个用 write_file 写入 .vue / .ts 文件
4. 写完后用 run_command("npm install && npm run build") 验证
5. 构建失败则修复重试
```

### Task 5: 重写 APITester — 真正执行 curl 测试

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

APITester 的 system_message 彻底重写：

```
你是接口测试专家。你有 run_command 和 read_file 工具。

工作流程：
1. 用 read_file 读取 docs/api-contract.md 获取 API 契约
2. 对每个接口，用 run_command 执行 curl 命令进行真实测试
   - 正常请求（curl -X POST -H "Content-Type: application/json" -d '...' http://localhost:8080/api/users）
   - 参数缺失（发送空 body）
   - 资源不存在（请求不存在的 ID）
3. 分析每个 curl 的返回结果（HTTP 状态码 + 响应体）
4. 汇总为 JSON 报告

输出 JSON：
{"total": N, "passed": N, "failed": N, "verdict": "PASS/FAIL", "details": [...]}
```

### Task 6: 重写 CodeReviewer — 读取真实文件

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

Reviewer 的 system_message 重写：

```
你是代码审查专家。你有 read_file, list_directory, search_in_file 工具。

工作流程：
1. 用 list_directory 列出所有 .java 和 .vue 文件
2. 逐个用 read_file 读取完整文件内容（不是截断版）
3. 用 search_in_file 搜索关键模式（如 "TODO", "FIXME", "SQL", "eval"）
4. 按三个维度审查

审查维度：
- L1 正确性：逻辑错误、空指针、边界条件
- L2 安全性：SQL 注入、XSS、敏感信息泄露
- L3 健壮性：异常处理、资源释放

仅报告置信度 ≥80 的问题。
输出 JSON：{"issues": [...], "verdict": "PASS/FAIL"}
```

### Task 7: 简化 phase_code_parallel — Agent 自主写文件

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

Phase 2 简化。Agent 有 tools 后，不再需要引擎解析代码块：

```python
async def phase_code_parallel(api_contract: str, requirement: str, writer: CodeWriter) -> dict:
    """Phase 2: 前后端并行 — Agent 自主写文件"""
    contract_str = _format_contract(api_contract)
    project_dir = str(writer.project_dir)

    fe_task = get_agent("frontend_coder").run(
        task=f"""请开发前端代码。

需求：{requirement}
项目目录：{project_dir}

请先用 read_file 读取 {project_dir}/docs/api-contract.md 获取 API 契约，
然后用 list_directory 查看项目结构，
最后用 write_file 写入所有前端文件。

写完后运行 npm run build 验证。"""
    )

    be_task = get_agent("backend_coder").run(
        task=f"""请开发后端代码。

需求：{requirement}
项目目录：{project_dir}

请先用 read_file 读取 {project_dir}/docs/api-contract.md 获取 API 契约，
然后用 list_directory 查看项目结构，
最后用 write_file 写入所有 Java 文件。

写完后运行 mvn compile 验证。"""
    )

    fe_result, be_result = await asyncio.gather(fe_task, be_task)
    # Agent 已经通过 tools 自主写文件了，不需要引擎再解析
    ...
```

### Task 8: 简化 phase_iterate — Agent 自主修复

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

Phase 4 不再需要引擎传代码内容给 Agent，Agent 自己有 read_file 工具：

```python
async def phase_iterate(validation, tests, project_dir, max_rounds=2):
    """Phase 4: Agent 自主迭代修复"""
    # 如果编译失败，让 BackendCoder/FrontendCoder 自己读文件、看错误、修复
    if validation.get("build", {}).get("errors"):
        fix_agent = get_agent("backend_coder")
        fix_prompt = f"""编译失败了，请自行修复。

项目目录：{project_dir}

请用 read_file 读取编译错误涉及的文件，分析错误原因，用 write_file 修复代码。
修复完后运行 mvn compile 验证。"""
        result = await fix_agent.run(task=fix_prompt)
        ...
```

### Task 9: 更新执行摘要和 Banner

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

- Banner 版本号改为 V4
- 执行摘要中增加"Agent 工具调用次数"统计

### Task 10: 更新 README.md

**修改文件**: `D:\code\DevEngine\README.md`

V4 版本说明，重点强调：
- Agent 自主工具调用（V3 → V4 的质变）
- 工具权限矩阵（哪个 Agent 能用什么工具）
- 真实测试（APITester 真跑 curl）
- 真实审查（Reviewer 真读文件）

---

## 技术约束（Claude Code 必须遵守）

1. **Python 3.12**
2. **pip 镜像**: `-i https://pypi.tuna.tsinghua.edu.cn/simple`
3. **不动 config.py 和 .env**
4. **不动 `_get_time_slot()` 三时段逻辑**
5. **不动 AGENT_CONFIG 中 providers 路由配置**
6. **关键：每个工具函数必须有完整的 docstring 和类型标注**，AutoGen 依赖这些生成 function calling schema
7. **reflect_on_tool_use=True** 是必须的，否则 Agent 调完工具就停了不会继续推理
8. **max_tool_iterations=5** 防止无限工具调用循环
9. **run_command 的 timeout 不要超过 60 秒**（编译可能慢，但 Agent 不应该卡住）
10. **代码注释用中文**

## V3 → V4 核心变化

| 维度 | V3 | V4 |
|------|----|----|
| Agent 本质 | 纯文本生成器 | **工具使用者**（有手有脚） |
| 写文件方式 | 引擎解析代码块 → write_file | Agent 自己调 write_file |
| 读文件方式 | 引擎截断传给 Agent | Agent 自己调 read_file |
| 编译验证 | 引擎固定跑 mvn | Agent 自己跑 run_command |
| API 测试 | LLM 编造测试文本 | Agent 真跑 curl |
| 代码审查 | 审查截断文本 | Agent 真读完整文件 |
| 修复循环 | 引擎传文本给 Agent | Agent 自己读错误、改文件、验证 |

## 文件变更总结

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `tools.py` | 修改 | 新增 4 个工具函数 + 完善 docstring |
| `autogen_engine.py` | **大改** | create_agent 注册 tools + 4 个 Agent 提示词重写 + Phase 2/4 简化 |
| `code_writer.py` | 保留但降级 | 仅作为 fallback，Agent 不用工具时的备选 |
| `README.md` | 重写 | V4 文档 |

## 验收标准

```bash
cd D:\code\DevEngine
rm -rf D:/code/TestV4
python autogen_engine.py run "开发一个简单的用户管理CRUD模块" --project D:/code/TestV4

# 期望结果：
# 1. Agent 在推理过程中自己调用 write_file 写入代码（不是引擎解析）
# 2. BackendCoder 自己跑 mvn compile 看编译结果
# 3. APITester 自己跑 curl 测试（如果后端能起来的话）
# 4. CodeReviewer 自己 read_file 读取完整代码
# 5. 控制台能看到工具调用日志（每次调用的函数名和参数）
```

## 重要提醒

- AutoGen 的 tools 机制依赖 **LLM 的 function calling 能力**。
  MiMo 和 GLM 都支持 function calling（model_info 中 function_calling=True 已配置）。
- 如果某个模型不支持 function calling，该 Agent 会退化为纯文本输出（降级行为）。
- `reflect_on_tool_use=True` 确保 Agent 调完工具后继续推理（否则调一次工具就结束了）。
- 工具函数的 **参数名和 docstring 是给 LLM 看的**，要写得清晰简洁。
