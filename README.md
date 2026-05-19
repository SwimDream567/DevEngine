# DevEngine V9 — AutoGen 多 Agent 并行开发引擎

基于微软 AutoGen 0.10 (AgentChat) 的多 Agent 并行开发引擎，实现 Web 界面 + 多任务并行 + 项目感知 + 增量开发。

## 核心特性

- **Web 界面**（V8 核心）：FastAPI 后端 + Vue 3 前端，对话式需求提交 + 实时任务面板
- **多任务并行**（V7）：Scheduler + Semaphore + 优先级队列，多项目同时开发
- **项目感知 + 增量开发**（V6）：采集已有项目上下文，基于现有代码增量开发，不覆盖已有文件
- **智能骨架跳过**：已有项目自动检测缺失骨架文件，只补缺不覆盖
- **上下文贯穿**：ProjectContext 贯穿所有 Phase（结构感知 + 代码感知 + 风格感知）
- **闭环修复**：修复→重编译→重测试→重审查，确保所有问题都被解决
- **Agent 状态隔离**：修复/测试/审查使用全新 Agent 实例，防止对话历史污染
- **全并行验证**：编译+测试+审查同时执行，省掉串行等待
- **前后端并行修复**：不再 if/elif 只修一个方向，前后端同时修复
- **Agent 自主工具调用**：Agent 拥有 read/write/run 工具，自主写文件、读错误、修复代码
- **多厂路由**：MiMo / GLM / DeepSeek，按时段+角色智能分配
- **成本追踪**：Token 用量追踪，按模型/任务统计

## V5 → V6 核心变化

| 维度 | V5 | V6 |
|------|----|----|
| 项目感知 | 无（每次从零开始） | **完整上下文采集（结构+代码+风格）** |
| 增量开发 | 不支持 | **检测已有代码，只新增/修改必要的文件** |
| 骨架生成 | 无条件执行 | **智能跳过（已有骨架不覆盖）** |
| Planner | 只看需求 | **看需求 + 项目现状，只规划增量部分** |
| Coder | 生成所有文件 | **读取现有风格，复用已有工具类，增量写入** |
| 上下文传递 | env_info 采集后遗忘 | **ProjectContext 贯穿所有 Phase** |
| 文件变更统计 | 无 | **新增 N 个，修改 M 个（基于 git diff）** |

## 架构（V6 6 Phase）

```
Phase 0: 项目上下文采集
  └─ 采集目录树、技术栈、已有代码、风格、Git 历史 → ProjectContext

Phase 1: 规划（串行）
  └─ Planner 基于项目现状规划增量 → API 契约 → 写入 docs/api-contract.md

Phase 2: 骨架 + 编码
  ├─ Scaffold → 智能跳过已有骨架，只补缺
  ├─ Frontend（Vue 3）── 增量开发，复用已有风格 ──┐
  │                    asyncio.gather                │
  └─ Backend（Spring Boot）── 增量开发，复用已有类 ──┘

Phase 3: 全并行验证（编译 + 测试 + 审查）
  ┌─ Maven/npm 编译 ──────────────────────────────┐
  ├─ API 测试（Agent 自主 curl）   asyncio.gather  │
  ├─ UI 测试（Agent 自主设计用例）                  │
  └─ 代码审查（Agent 自主 read_file）               ┘

Phase 4: 闭环修复（最多 2 轮）
  ┌─ 前端修复（新 Agent 实例）──── asyncio.gather ─┐
  └─ 后端修复（新 Agent 实例）─────────────────────┘
  → 重编译 → 重测试 → 重审查 → 全部通过？→ 结束/继续

Phase 5: 提交 + 报告
  └─ git commit + 增量统计 + 开发报告
```

## ProjectContext 数据结构

```python
@dataclass
class ProjectContext:
    project_dir: str
    is_new_project: bool                    # 新项目 or 已有项目
    tech_stack: list[str]                   # ["Spring Boot", "Vue"]
    file_count: int
    directory_tree: str                     # 目录树（排除 node_modules/target）
    existing_files: dict[str, int]          # {相对路径: 行数}
    key_files: dict[str, str]               # {文件名: 内容(截断3000字符)}
    existing_entities: list[str]            # 已有 Entity 类名
    existing_controllers: list[str]         # 已有 Controller 类名
    existing_services: list[str]            # 已有 Service 类名
    existing_vue_components: list[str]      # 已有 Vue 组件名
    response_format: str | None             # 统一响应格式（如 "Result"）
    base_controller: str | None             # 基类名（如 "BaseController"）
    package_name: str | None                # Java 包名
    recent_commits: list[str]               # 最近 Git 提交
```

## Agent 工具权限矩阵

| Agent | write_file | read_file | run_command | list_directory | search_in_file | force_recreate |
|-------|:---:|:---:|:---:|:---:|:---:|:---:|
| Planner | - | - | - | - | - | - |
| Scaffold | ✅ | ✅ | - | - | - | 编码阶段 |
| FrontendCoder | ✅ | ✅ | ✅ | ✅ | - | 修复阶段 ✅ |
| BackendCoder | ✅ | ✅ | ✅ | ✅ | - | 修复阶段 ✅ |
| APITester | - | ✅ | ✅ | - | - | ✅ |
| UITester | - | ✅ | ✅ | - | - | ✅ |
| CodeReviewer | - | ✅ | - | ✅ | ✅ | ✅ |

## 快速开始

```bash
# 1. 配置 API keys
cp .env.example .env
# 编辑 .env 填入你的 key

# 2. 安装依赖
pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple

# 3. 新项目 — 从零生成
python autogen_engine.py run "开发一个用户CRUD模块" --project D:/code/TestUserCRUD

# 4. 增量开发 — 在已有项目上扩展（V6 核心能力）
python autogen_engine.py run "增加订单管理功能" --project D:/code/TestUserCRUD
# → 自动检测已有代码，只新增订单相关文件，不覆盖用户模块

# 5. 提交任务到队列
python autogen_engine.py submit "用户管理" "实现用户CRUD + JWT认证" --project D:/code/UserAuth

# 6. 启动 24/7 引擎
python autogen_engine.py start
```

## CLI 命令

| 命令 | 说明 | 示例 |
|------|------|------|
| `start` | 启动 24/7 守护进程 | `python autogen_engine.py start` |
| `run` | 单次执行开发流程 | `python autogen_engine.py run "需求" --project DIR` |
| `submit` | 提交任务到队列 | `python autogen_engine.py submit "名称" "描述" --project DIR` |
| `list` | 查看任务队列 | `python autogen_engine.py list` |
| `agents` | 显示 Agent 配置 | `python autogen_engine.py agents` |

## 三时段路由策略

| 时段 | MiMo | GLM | 策略 |
|------|------|-----|------|
| 00-08 | 0.8x (非高峰!) | 1x | 全部 MiMo（最省！） |
| 08-14 | 1x | 1x (限时福利) | 关键角色用 GLM-5.1 |
| 14-18 | 1x | 3x (高峰!) | 避开 GLM-5.1，回退 MiMo |
| 18-24 | 1x | 1x (限时福利) | 关键角色用 GLM-5.1 |

## V1 → V2 → V3 → V4 → V5 → V6 变更日志

| 版本 | 变更 |
|------|------|
| V1 | 基础架构：6 Agent + 代码落地 + 迭代修复 |
| V2 | 智能代码落地：强制带路径代码块 + 文件冲突检测 + 开发报告 |
| V3 | 项目骨架补全：Scaffold Agent + 编译验证（mvn/npm）+ 基于编译错误修复 |
| V4 | Agent 自主工具调用：Agent 拥有 read/write/run 工具，自主写文件、修复代码 |
| V5 | **闭环修复+状态隔离**：前后端并行修复、完整重验证循环、修复用新 Agent 实例 |
| V6 | **项目感知+增量开发**：ProjectContext 贯穿所有 Phase、智能骨架跳过、基于已有代码增量开发 |

## 文件结构

```
D:\code\DevEngine\
├── autogen_engine.py    # 核心引擎（V6 6 Phase + ProjectContext）
├── tools.py             # Agent 工具函数
├── code_writer.py       # 代码落地引擎（fallback）
├── config.py            # 多厂 API 配置
├── .env                 # API keys
├── requirements.txt     # 依赖
├── tasks.json           # 任务队列
├── agents/              # Agent 配置（YAML + Markdown）
│   ├── planner/
│   ├── scaffold/
│   ├── frontend_coder/
│   ├── backend_coder/
│   ├── api_tester/
│   ├── ui_tester/
│   └── reviewer/
└── README.md            # 本文件

输出目录（自动生成）:
├── docs/
│   ├── api-contract.md  # API 契约
│   ├── plans/plan.md    # 开发计划
│   ├── reports/         # 测试/审查报告
│   └── dev-report.md    # 开发报告（含增量统计）
├── src/
│   ├── main/java/       # Java 后端代码
│   └── *.vue, *.ts      # Vue 前端代码
├── pom.xml              # Maven 配置（骨架）
├── package.json         # npm 配置（骨架）
└── ...
```

## 验收标准

```bash
cd D:\code\DevEngine

# 测试 1: agents 命令
python autogen_engine.py agents    # 7 个 Agent 显示正常

# 测试 2: 新项目（应该正常从零生成）
python autogen_engine.py run "开发一个用户管理CRUD" --project D:/code/TestV6_new

# 测试 3: 增量项目（V6 核心测试）
python autogen_engine.py run "开发一个用户管理CRUD" --project D:/code/TestV6_inc
# 然后在已有项目上增量开发
python autogen_engine.py run "在用户管理基础上增加订单管理功能" --project D:/code/TestV6_inc
# 期望:
#   Phase 0 显示 "已有项目: Spring Boot + Vue, X 个文件"
#   Phase 1.5 跳过骨架生成
#   Phase 1 只规划订单相关的 API（不重复用户 API）
#   Phase 2 Coder 读取已有的 Result<T>/BaseController 并复用
#   最终: 新增 Order 相关文件，不覆盖 User 相关文件
```

## 技术栈

- Python 3.12
- AutoGen 0.10 (AgentChat)
- OpenAI SDK (兼容接口)
- asyncio (并行执行)
- MiMo / GLM / DeepSeek (模型 API)
