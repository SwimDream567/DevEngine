# DevEngine V2 迭代计划 — 智能代码落地 + 项目感知 + 开发报告

## 项目路径
`D:\code\DevEngine\`

## V1 已完成 & 发现的问题

V1 端到端跑通（125.9 秒），6 Phase 全部执行成功。但暴露了以下核心问题：

### 问题 1：Agent 输出的代码没有正确拆分文件（最关键）
Agent 输出的是一整个大 markdown 文本，`parse_code_blocks` 只识别了 `config.json`，
真正的前端 .vue / 后端 .java 文件没有被 ` ```java // path/file.java ``` ` 格式标注，
导致代码落地不完整。

**根因**：Agent 的 system_message 没有强制要求用带文件路径的代码块格式输出。

### 问题 2：parse_code_blocks 正则不够健壮
- 不支持 ` ```java:path/file.java``` ` 格式（很多 LLM 常用冒号格式）
- 不支持 ` ```java filename=UserController.java``` ` 格式
- 如果代码块内包含 ``` 会误截断

### 问题 3：迭代修复是"伪修复"
Phase 4 的修复只是把审查报告再发给 Agent，没有把实际磁盘上的代码内容传给它，
Agent 不知道自己之前输出了什么、写了什么文件，无法精准修复。

### 问题 4：没有开发报告生成
Phase 5 只做了 git commit，没有生成最终的开发报告（谁做了什么、耗时多少、结果如何）。

### 问题 5：前后端代码覆盖写入冲突
前后端并行时，如果都写了同名文件（如 config.json），后写入的会覆盖先写入的。

---

## V2 任务清单

### Task 1: 强化 Agent 提示词 — 强制输出带文件路径的代码块

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

修改 `AGENT_CONFIG` 中 `frontend_coder` 和 `backend_coder` 的 `system_message`，增加严格的输出格式要求：

**前端 FrontendCoder 的 system_message 改为**：
```
你是高级前端工程师，精通 Vue 3 + TypeScript + Element Plus。

规则：
1. 严格按照 API 契约中的字段名定义 TypeScript 接口
2. 所有组件使用 Composition API + <script setup>
3. 每个文件必须用以下格式的代码块输出：

```vue // src/views/UserList.vue
<template>
  ...实际代码...
</template>
```

```typescript // src/api/user.ts
import request from '@/utils/request'
...实际代码...
```

4. 每个代码块的格式必须是 ```语言 // 相对路径/文件名.扩展名
5. 代码块的语言标识和文件扩展名必须匹配
6. 必须输出至少 3 个文件：视图组件(.vue) + API 接口(.ts) + 类型定义(.ts)
7. 不要输出多余的说明文字，只输出代码块
```

**后端 BackendCoder 的 system_message 改为**：
```
你是高级后端工程师，精通 Spring Boot 3.x + MyBatis-Plus。

规则：
1. 严格按照 API 契约中的字段名定义 VO/DTO
2. 统一响应格式：{code, message, data}
3. 每个文件必须用以下格式的代码块输出：

```java // src/main/java/com/example/controller/UserController.java
package com.example.controller;
...实际代码...
```

```yaml // src/main/resources/application.yml
server:
  port: 8080
```

4. 每个代码块的格式必须是 ```语言 // 相对路径/文件名.扩展名
5. 代码块的语言标识和文件扩展名必须匹配
6. 必须输出至少 4 个文件：Controller + Service + Entity + application.yml
7. 不要输出多余的说明文字，只输出代码块
```

### Task 2: 增强 parse_code_blocks — 支持多种代码块格式

**修改文件**: `D:\code\DevEngine\tools.py`

重写 `parse_code_blocks` 函数，支持以下所有格式：

```markdown
```java // src/main/java/com/example/UserController.java   ← V1 已支持
```java:src/main/java/com/example/UserController.java        ← 冒号格式（新增）
```java filename=UserController.java                         ← filename= 格式（新增）
```java // UserController.java (package: com.example.controller)  ← 带注释（新增）
```

正则改为：
```python
# 依次尝试多种格式
patterns = [
    r'```(\w+)\s*//\s*([^\n(]+)',          # ```java // path/file.java
    r'```(\w+)\s*:\s*([^\n]+)',             # ```java:path/file.java
    r'```(\w+)\s+filename=(\S+)',           # ```java filename=file.java
    r'```(\w+)\s*//\s*(\S+)',               # ```java // file.java
]
```

同时修复内嵌 ``` 导致截断的问题：用 `re.finditer` 匹配开标记，然后向后找最近的同语言闭标记。

### Task 3: 增加文件冲突检测

**修改文件**: `D:\code\DevEngine\code_writer.py`

在 `write_agent_output` 方法中：

```python
def write_agent_output(self, agent_name: str, output: str) -> list[str]:
    code_blocks = parse_code_blocks(output)
    written = []

    for block in code_blocks:
        file_path = self._resolve_file_path(block["filename"], block["language"])

        # 新增：冲突检测
        if file_path.exists():
            existing_size = file_path.stat().st_size
            new_size = len(block["content"].encode('utf-8'))
            if existing_size > 100 and new_size < 50:
                # 已有大文件被小内容覆盖，跳过
                print(f"  ⚠️ [{agent_name}] 跳过覆盖: {file_path} (已有 {existing_size}B > 新 {new_size}B)")
                continue

        # 写入
        result = write_file(str(file_path), block["content"])
        ...
```

### Task 4: 修复迭代修复 — 传入实际文件内容

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

修改 `phase_iterate` 函数：

```python
async def phase_iterate(code, tests, api_contract, writer, max_rounds=2):
    """Phase 4: 迭代修复循环"""

    # 新增：读取磁盘上的实际文件内容
    written_files = writer.get_written_files()
    actual_code = {}
    for f in written_files:
        if f.endswith(('.java', '.vue', '.ts', '.js', '.yml')):
            try:
                content = read_file(f)
                actual_code[f] = content
            except:
                pass

    # 将实际文件内容 + 审查报告一起发给修复 Agent
    fix_prompt = f"""
请修复以下代码中的问题。

## 当前文件内容
{_format_files_for_prompt(actual_code)}

## 审查报告发现的问题
{tests.get('review', '')}

请输出修复后的完整代码，每个文件用 ```语言 // 路径 ``` 格式。
"""
```

### Task 5: 修改 Phase 2 — 分离前后端代码写入

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

修改 `phase_code_parallel`，在 `asyncio.gather` 之后分别调用 `write_agent_output`：

```python
async def phase_code_parallel(api_contract, requirement, writer):
    # 并行调用 Agent
    fe_result, be_result = await asyncio.gather(fe_task, be_task)

    fe_text = _extract_result_text(fe_result)
    be_text = _extract_result_text(be_result)

    # 分别写入，避免并行写入冲突
    fe_files = writer.write_agent_output("FrontendCoder", fe_text)
    be_files = writer.write_agent_output("BackendCoder", be_text)

    return {"frontend": fe_text, "frontend_files": fe_files,
            "backend": be_text, "backend_files": be_files}
```

### Task 6: 新增开发报告生成

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

在 Phase 5 git commit 之后，生成最终开发报告 `docs/dev-report.md`：

```python
async def phase_report(project_dir, requirement, plan, code, tests, iterate_result, commit_hash, elapsed, writer):
    """Phase 5.5: 生成开发报告"""

    report = f"""# 开发报告

## 需求
{requirement}

## 执行摘要
- 引擎: DevEngine V2 (AutoGen 0.10)
- 耗时: {elapsed:.1f} 秒
- Commit: {commit_hash}

## API 契约
- 接口数: {len(plan.get('api_contract', {}).get('endpoints', []))}
- 数据模型: {len(plan.get('api_contract', {}).get('models', []))}

## 代码输出
- 前端文件: {len(code.get('frontend_files', []))}
- 后端文件: {len(code.get('backend_files', []))}

## 测试结果
- API 测试: {tests.get('api_verdict', 'N/A')}
- UI 测试: {tests.get('ui_verdict', 'N/A')}
- 代码审查: {tests.get('review_verdict', 'N/A')}

## 迭代修复
- 修复轮次: {iterate_result.get('rounds', 0)}
- 是否修复成功: {'是' if iterate_result.get('fixed') else '否'}

## 文件列表
{chr(10).join(f'- `{f}`' for f in writer.get_written_files())}
"""
    writer.write_report("dev-report", report)
```

### Task 7: 增强 Phase 0 — 技术栈自动检测

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

```python
async def phase_env_check(project_dir):
    """Phase 0: 环境检查 — 增强技术栈检测"""

    tech_stack = []
    project_path = Path(project_dir)

    # 检测 Spring Boot
    if (project_path / "pom.xml").exists() or (project_path / "build.gradle").exists():
        tech_stack.append("Spring Boot")

    # 检测 Vue
    if (project_path / "package.json").exists():
        pkg = json.loads((project_path / "package.json").read_text())
        if "vue" in str(pkg.get("dependencies", {})):
            tech_stack.append("Vue")
        if "react" in str(pkg.get("dependencies", {})):
            tech_stack.append("React")

    # 检测 Python
    if (project_path / "requirements.txt").exists() or (project_path / "pyproject.toml").exists():
        tech_stack.append("Python")

    tech_str = " + ".join(tech_stack) if tech_stack else "new (空项目)"
    print(f"  🔧 检测到技术栈: {tech_str}")

    # 返回技术栈信息，后续 Phase 可以据此调整 Agent 行为
    return {"tech_stack": tech_str, "technologies": tech_stack, ...}
```

### Task 8: 更新 run_dev() 主流程

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

更新 Banner 版本号为 V2，在 Phase 5 之后增加开发报告：

```python
# Phase 5: Git 提交
commit_hash = await phase_commit(...)

# Phase 5.5: 开发报告
await phase_report(project_dir, requirement, plan, code, tests,
                   iterate_result, commit_hash, elapsed, writer)
```

### Task 9: 辅助函数增强

**修改文件**: `D:\code\DevEngine\autogen_engine.py`

新增辅助函数：

```python
def _format_files_for_prompt(files_dict: dict, max_chars: int = 8000) -> str:
    """将文件字典格式化为 Agent 可读的 prompt 文本
    files_dict: {filepath: content}
    """
    lines = []
    total = 0
    for path, content in files_dict.items():
        if total >= max_chars:
            lines.append(f"\n... (截断，共 {len(files_dict)} 个文件)")
            break
        lines.append(f"\n### {path}\n```\n{content}\n```")
        total += len(content)
    return "\n".join(lines)
```

### Task 10: 更新 README.md

**修改文件**: `D:\code\DevEngine\README.md`

更新为 V2 版本说明，包括：
- 6 Phase 架构图
- 代码落地流程说明
- 三时段路由策略
- V1 → V2 变更日志

---

## 技术约束（Claude Code 必须遵守）

1. **Python 3.12**，虚拟环境 `D:\code\python_venv\venv`
2. **pip 镜像**: `-i https://pypi.tuna.tsinghua.edu.cn/simple`
3. **不动 config.py 和 .env**
4. **不动 tools.py 中 write_file / read_file / list_files / run_command 的接口**
5. **不动 `_get_time_slot()` 三时段逻辑**
6. **不动 AGENT_CONFIG 中 providers 的三时段路由配置**
7. **只改 system_message 和新增函数**
8. **代码注释用中文**

## 文件变更总结

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `autogen_engine.py` | 修改 | Agent 提示词强化 + 迭代修复传入实际代码 + 开发报告 + 技术栈检测 |
| `tools.py` | 修改 | parse_code_blocks 支持多种格式 |
| `code_writer.py` | 修改 | 文件冲突检测 |
| `README.md` | 重写 | V2 文档 |

## 验收标准

```bash
cd D:\code\DevEngine
rm -rf D:/code/TestV2
python autogen_engine.py run "开发一个任务管理模块，支持任务的创建、查看、编辑、删除" --project D:/code/TestV2

# 期望结果：
# 1. D:/code/TestV2/ 下至少有 6 个文件（3+ 前端 + 3+ 后端）
# 2. 文件路径正确（src/views/xxx.vue, src/main/java/.../xxx.java）
# 3. docs/dev-report.md 开发报告存在
# 4. git commit 成功
# 5. 没有同名文件覆盖冲突
```
