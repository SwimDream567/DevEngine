# DevEngine 项目全面分析报告

> 生成时间: 2026-05-07
> 分析范围: 全部源码 + V1~V8 计划文件 + 运行日志 + 任务历史

---

## 一、项目定位与目标

**DevEngine 是一个基于多 Agent 协作的 AI 自动化软件开发引擎。** 它的核心理念是：用户用自然语言描述需求，引擎自动完成"规划 -> 编码 -> 验证 -> 修复 -> 提交"的完整软件开发流程，生成可运行的 Spring Boot + Vue 3 前后端分离项目。

### 核心价值主张

- **自然语言驱动开发**：用户只需描述需求，无需手动编写代码
- **多 Agent 并行协作**：7 个专业 Agent 分工协作，前后端并行开发
- **项目感知 + 增量开发**：能理解已有项目代码结构，在现有基础上增量扩展
- **闭环质量保障**：自动编译验证 -> 测试 -> 审查 -> 修复，形成质量闭环
- **可视化监控**：3D 办公室场景实时展示 Agent 工作状态

### 不再是"开发引擎"

值得注意的是，V8 引入了 **3D 办公室可视化场景**（Three.js），将 Agent 拟人化为在办公室中工作的角色。这使得 DevEngine 不仅是一个开发工具，更是一个 **Agent 协作的展示平台和教育工具**。

---

## 二、技术栈全景

### 2.1 后端（Python）

| 组件 | 技术 | 版本/说明 |
|------|------|-----------|
| 运行时 | Python | 3.12 |
| AI 框架 | AutoGen AgentChat | 0.10（微软多 Agent 框架） |
| LLM 接口 | OpenAI SDK（兼容接口） | 通过 autogen-ext 调用 |
| Web 后端 | FastAPI | 0.115+ |
| ASGI 服务器 | Uvicorn | -- |
| 异步运行时 | asyncio | Python 内置 |
| 环境管理 | python-dotenv | .env 配置 |
| YAML 解析 | PyYAML | Agent 配置文件 |

**LLM 模型路由（5 个提供商）**：

| Provider | 基础模型 | 角色 | 计费特点 |
|----------|---------|------|---------|
| 智谱 GLM | GLM-4-plus / GLM-4-flash | 全角色 | 非高峰 1x, 高峰 3x |
| MiMo Standard | mimo-v2-omni / mimo-v2.5 | 全角色 | 非高峰 0.8x |
| MiMo Max | mimo-v2.5-pro | 规划/审查 | 高性能 |
| DeepSeek | deepseek-chat | 全角色 | 仅体验账户 |
| MiniMax | MiniMax-M1 | 全角色 | 未续费 |

三时段路由策略：
- 00:00-08:00 -> MiMo 非高峰 0.8x（最省钱）
- 08:00-14:00 / 18:00-24:00 -> GLM 非高峰 1x（限时福利）
- 14:00-18:00 -> 避开 GLM-5.1（高峰 3x），回退 MiMo

### 2.2 前端（Web UI）

| 组件 | 技术 | 版本 |
|------|------|------|
| 框架 | Vue 3 + TypeScript | 3.4+ |
| UI 库 | Element Plus | 2.5+ |
| 构建工具 | Vite | 5.2+ |
| 路由 | Vue Router | 4.3+ |
| HTTP 客户端 | Axios | 1.7+ |
| 工具库 | @vueuse/core | 10.9+ |
| 日期处理 | dayjs | 1.11+ |
| Markdown 渲染 | marked | 18.0+ |

### 2.3 3D 可视化引擎

| 组件 | 技术 | 说明 |
|------|------|------|
| 3D 渲染 | Three.js | 0.183 |
| 物理引擎（已安装未使用） | @dimforge/rapier3d-compat | WASM 3D 物理引擎 |
| 像素风格 2D 渲染 | 自研 Canvas 2D 引擎 | office/ 模块 |
| 模型格式 | GLB（Kenney Cube Pets） | 卡通动物模型 |
| 相机控制 | OrbitControls | 轨道相机 |

### 2.4 生成目标项目的技术栈

引擎生成的项目默认使用：

| 层 | 技术 |
|----|------|
| 后端 | Spring Boot 3.x + MyBatis-Plus + MySQL |
| 前端 | Vue 3 + TypeScript + Element Plus + Vite |
| 通信 | Axios（前端） -> REST API（后端） |

---

## 三、架构设计

### 3.1 整体架构

```
用户（CLI / Web 浏览器）
  │
  ├── CLI 模式: python autogen_engine.py run/start/submit
  │
  └── Web 模式: FastAPI (8000) + Vue 3 (5173)
        │              │
        │    REST API   │  WebSocket（实时推送）
        │              │
        └──────────────┘
              │
         ┌────┴────┐
         │ Scheduler │ ← 任务调度器（优先级队列 + 并发控制）
         └────┬────┘
              │
         TaskRunner（独立 Agent 缓存）
              │
         6 Phase 开发流程:
         ┌─────────────────────────────────────────────┐
         │ Phase 0: 项目上下文采集（ProjectContext）     │
         │ Phase 1: 需求规划 + API 契约设计             │
         │ Phase 2: 骨架生成 + 前后端并行编码            │
         │ Phase 3: 编译 + 测试 + 审查（全并行）         │
         │ Phase 4: 闭环修复（最多 2 轮）               │
         │ Phase 5: Git 提交 + 开发报告                  │
         └─────────────────────────────────────────────┘
              │
         7 个 Agent 协作:
         Planner / Scaffold / FrontendCoder / BackendCoder
         APITester / UITester / CodeReviewer
```

### 3.2 Agent 角色分工

| Agent | 职责 | 可用工具 |
|-------|------|---------|
| Planner | 需求分析、API 契约设计、任务拆分 | 无（纯输出） |
| Scaffold | 项目骨架文件生成（pom.xml、Application.java 等） | write_file, read_file, file_exists |
| FrontendCoder | Vue 3 + TS 前端代码编写 | write_file, read_file, list_directory, file_exists, run_command |
| BackendCoder | Spring Boot 后端代码编写 | 同上 |
| APITester | API 接口测试（curl） | run_command, read_file |
| UITester | UI 测试（设计用例） | run_command, read_file |
| CodeReviewer | 代码审查（正确性/安全/健壮性） | read_file, list_directory, search_in_file |

### 3.3 核心数据流

```
需求描述
  ↓
ProjectContext（项目上下文采集）
  ├── 目录树、技术栈、文件数
  ├── 已有代码扫描（Entity/Controller/Service/Vue组件）
  ├── 代码风格检测（响应格式、基类、包名）
  └── Git 历史
  ↓
API 契约（docs/api-contract.md）→ 贯穿所有 Phase
  ↓
骨架生成（智能跳过已有文件）
  ↓
前后端并行编码（Agent 自主调用工具写文件）
  ↓
全并行验证（编译 + 测试 + 审查）
  ↓
闭环修复（错误分类 -> 前后端并行修 -> 重验证）
  ↓
Git 提交 + 开发报告（含增量统计）
```

---

## 四、各模块功能说明

### 4.1 核心引擎文件

| 文件 | 行数 | 功能 |
|------|------|------|
| `autogen_engine.py` | 2063 | 核心引擎：6 Phase 工作流、Agent 管理、CLI 入口 |
| `config.py` | 88 | 5 个 LLM Provider 定义（API Key + Base URL + 模型映射） |
| `tools.py` | 325 | Agent 可调用的工具函数（文件操作、命令执行、代码解析） |
| `code_writer.py` | 260 | 代码落地引擎：解析 Agent 输出、写入项目文件、冲突检测 |
| `scheduler.py` | 88 | 任务调度器：并发槽位、优先级队列、Semaphore 限流 |
| `task_runner.py` | 89 | 独立任务执行器：每个任务有独立的 Agent 缓存 |
| `cost_tracker.py` | 99 | Token 用量追踪：按任务/模型/Agent 维度统计 |

### 4.2 Web 后端（server/）

| 文件 | 功能 |
|------|------|
| `server/app.py` | FastAPI 应用：CORS、路由注册、WebSocket 实时推送、静态文件 |
| `server/models.py` | Pydantic 模型：TaskCreateRequest、TaskResponse |
| `server/routes/tasks.py` | 任务 CRUD API：创建/列表/详情/取消/重试/报告/文件树 |
| `server/routes/costs.py` | 消耗统计 API |
| `server/routes/agents.py` | Agent 信息 API |

### 4.3 前端页面（web/src/views/）

| 页面 | 路由 | 功能 |
|------|------|------|
| DashboardView | /dashboard | 工作台：统计卡片、最近任务、Agent 状态 |
| KanbanView | /tasks | 任务看板：卡片式展示任务状态 |
| TaskDetailView | /tasks/:id | 任务详情：执行过程、文件变更 |
| SubmitView | /submit | 提交需求：表单式输入 |
| CostView | /costs | 资源消耗：Token 用量、模型统计 |
| AgentView | /agents | Agent 状态面板 |
| LiveView | /live | 协作直播：3D 场景全屏 + Agent 状态栏 |
| SceneEditorView | /scene-editor | 3D 场景编辑器：添加/编辑/导出场景物品 |
| PoseEditorView | /pose-editor | 动作编辑器：关节姿态调整、预设动作 |

### 4.4 3D 场景引擎（web/src/scene/）

这是项目中最复杂的可视化模块，使用 Three.js 构建了一个等轴测视角的办公室 3D 场景。

| 文件 | 行数 | 功能 |
|------|------|------|
| `OfficeScene.ts` | 844 | 主类：场景搭建、渲染循环、Agent 行为驱动 |
| `BlockHuman.ts` | ~300 | 可动关节方块小人模型（圆角方块风格） |
| `obstacles.ts` | 167 | **碰撞检测系统：圆形 + 矩形碰撞体 + 避障滑动算法** |
| `behavior.ts` | 163 | 行为模式定义：坐/站/走/开会的动画关键帧 |
| `layout.ts` | ~200 | 办公室布局：8 个工位（2 簇 x 4）的空间坐标 |
| `constants.ts` | -- | 常量定义（高度、偏移量等） |
| `meeting.ts` | -- | 会议系统：座位分配、对话气泡 |
| `agent-config.ts` | -- | Agent 3D 配置：模型、颜色、位置 |
| `textures.ts` | -- | 程序化纹理生成（木头、墙壁） |
| `model-cache.ts` | -- | GLTF 模型缓存 |
| `theme.ts` | -- | 主题颜色配置 |
| `assets.ts` | -- | 资源路径定义 |

### 4.5 2D 像素引擎（web/src/office/）

一个独立的 2D Canvas 像素风格办公室渲染系统，与 3D 场景并行存在。

| 模块 | 功能 |
|------|------|
| `engine/` | 游戏循环、角色管理、办公室状态 |
| `layout/` | 瓦片地图、家具目录、布局序列化 |
| `sprites/` | 精灵图缓存和加载 |
| `layout/tileMap.ts` | **BFS 寻路算法 + 瓦片通行判断** |
| `types.ts` | 2D 场景类型定义（瓦片、家具、角色、方向） |

### 4.6 Agent 配置（agents/）

每个 Agent 有两个配置文件：

| 文件 | 功能 |
|------|------|
| `agent.yaml` | 结构化配置：名称、描述、三时段模型路由、工具列表 |
| `system.md` | 系统提示词（System Message）：角色定义、工作流程、输出格式 |

7 个 Agent 目录：`planner/`、`scaffold/`、`frontend_coder/`、`backend_coder/`、`api_tester/`、`ui_tester/`、`reviewer/`

---

## 五、V1 ~ V8 演进路线

### V1 -- 代码落地 + 工具执行 + 迭代修复
**核心问题**: Agent 只输出文本，不写文件、不执行命令、不验证
**解决**: 创建 tools.py（文件操作工具）+ code_writer.py（代码落地引擎）+ 6 Phase 工作流
**耗时**: 端到端 125.9 秒

### V2 -- 智能代码落地 + 项目感知 + 开发报告
**核心问题**: Agent 输出代码无法正确拆分文件、迭代修复是"伪修复"
**解决**: 强制带路径代码块格式、增强 parse_code_blocks 正则、传入实际文件内容给修复 Agent、文件冲突检测、开发报告生成
**耗时**: 148.6 秒，15 个代码文件正确落地

### V3 -- 项目骨架补全 + 编译验证闭环
**核心问题**: 生成的代码没有项目骨架（pom.xml、Application.java 等），无法编译运行
**解决**: 新增 Scaffold Agent 生成骨架文件、真正的编译验证（mvn compile / npm build）、基于编译错误的迭代修复
**耗时**: 173.5 秒，37 个文件

### V4 -- Agent 自主工具调用
**核心问题**: Agent 是"纯文本生成器"，工具调用由引擎硬编码
**解决**: Agent 注册 tools（write_file/read_file/run_command 等），自主决定何时读文件、写文件、执行命令。APITester 真跑 curl，CodeReviewer 真读文件
**耗时**: 280 秒，26 文件，3928 行

### V5 -- 闭环修复 + Agent 状态隔离
**核心问题**: 前后端只修一个方向（if/elif）、修复后不重测、Agent 对话历史污染
**解决**: 前后端并行修复、完整重验证循环（编译+测试+审查）、修复用全新 Agent 实例（force_recreate）
**耗时**: 292 秒，闭环修复生效

### V6 -- 项目感知 + 增量开发（核心里程碑）
**核心问题**: 引擎是"瞎子"，不看项目已有代码，每次从零生成
**解决**: ProjectContext 贯穿所有 Phase、采集结构/代码/风格、智能骨架跳过、增量开发不覆盖已有文件、git diff 统计变更
**价值**: 从"从零造项目"到"在已有基础上增量开发"的质变

### V7 -- 多项目并行 + 资源管控
**核心问题**: 串行处理任务、全局 Agent 缓存冲突、无优先级
**解决**: TaskScheduler + Semaphore 并发控制、TaskRunner 独立 Agent 缓存、优先级队列、CostTracker Token 追踪

### V8 -- Web 界面 + 3D 可视化（当前版本）
**核心问题**: 纯 CLI 体验差、无实时进度展示、消耗不可视
**解决**: FastAPI 后端 + Vue 3 前端、WebSocket 实时推送、3D 办公室可视化（Three.js）、场景编辑器、动作编辑器、任务看板、消耗仪表盘
**新增**: Two.js 像素风格 2D 引擎（office/）、方块小人模型（BlockHuman）、碰撞避障系统

### 演进总结

| 维度 | V1-V5 | V6-V8 |
|------|-------|-------|
| 核心方向 | 引擎能力建设（能跑、能编译、能修复） | 平台化（增量开发、多任务、可视化） |
| 代码量 | ~1500 行（纯引擎） | ~4000+ 行（引擎 + Web + 3D） |
| 交互方式 | CLI | CLI + Web UI |
| 可视化 | 无 | 3D 办公室 + 2D 像素 |

---

## 六、当前状态分析

### 6.1 已完成的功能

**引擎核心（完成度高）**:
- 6 Phase 工作流全部实现并验证
- 7 个 Agent 配置完成，工具注册正常
- 项目感知 + 增量开发能力
- 闭环修复（编译 -> 测试 -> 审查 -> 修复 -> 重验证）
- 多任务并行调度（Scheduler + TaskRunner）
- Token 消耗追踪
- 三时段模型路由（MiMo / GLM）

**Web 后端（完成度高）**:
- FastAPI 应用完整搭建
- 任务 CRUD API（创建/列表/详情/取消/重试）
- WebSocket 实时状态推送
- 目录浏览 API
- 静态文件服务（生产模式）

**Web 前端（基本完成）**:
- 9 个页面全部创建（工作台/看板/详情/提交/消耗/Agent/直播/场景编辑/动作编辑）
- Vue Router 路由配置完整
- WebSocket 连接管理
- 任务状态管理

**3D 可视化（有亮点）**:
- Three.js 办公室场景完整搭建
- 8 个工位（2 簇 2x2）布局
- 方块小人模型（带关节动画：坐/站/走/开会）
- 碰撞检测 + 避障系统
- GLB 模型加载（Kenney Cube Pets 动物模型）
- OrbitControls 轨道相机

**2D 像素引擎（部分完成）**:
- Canvas 2D 渲染管线
- 瓦片地图系统
- BFS 寻路算法
- 精灵图系统

### 6.2 正在进行 / 未完成的工作

**V8 计划中部分未完全落地的功能**:
1. **对话式需求提交**（ChatView）-- 页面文件存在但路由中未配置，实际使用 SubmitView 替代
2. **消耗仪表盘的图表**（ECharts 趋势图）-- 未引入 ECharts，消耗页面功能较简单
3. **历史会话按日期分组搜索** -- HistoryView 页面不在路由中
4. **实时 Agent 工具调用展示** -- WebSocket 只推送任务状态，未推送 Agent 工具调用事件
5. **任务暂停/取消** -- 取消逻辑存在但运行中的任务无法真正中断

**引擎层面待改进**:
1. **APITester 的真实测试依赖后端启动**，但 Spring Boot 启动耗时过长（依赖下载），经常超时降级为模拟测试
2. **UITester 始终是"想象测试"**，没有真正的浏览器测试能力
3. **CodeReviewer 的 JSON 输出不稳定**，MiMo 模型有时输出 XML 格式而非 JSON
4. **CostTracker 未与 AutoGen 的 model_client 集成**，token 用量统计不完整
5. **增量开发的文件覆盖风险**，prompt 中强调"不覆盖"但 Agent 有时会用 write_file 覆盖已有文件

### 6.3 已知的任务执行历史

从 `tasks.json` 可见共 5 次任务执行：

| 任务 | 耗时 | 目标项目 | 结果 |
|------|------|---------|------|
| HelloWorld 测试 | 287s | D:/code/test-hello | done |
| 销售系统智能推荐+AI客服 | 322s | D:/code/AIMall | done |
| 分析不足并完善 | 281s | D:/code/AIMall | done |
| 再次分析完善 | 575s | D:/code/AIMall | done |
| 第三次完善 | 802s | D:/code/AIMall | done |

观察：引擎能成功完成任务，但增量完善模式耗时逐渐增长（281s -> 575s -> 802s），说明上下文量增大后 Agent 处理变慢。

---

## 七、碰撞检测与 AI 寻路避障能力分析

这是本次分析的重点关注项。

### 7.1 已有的碰撞检测能力

项目中有 **两套独立的碰撞检测实现**：

#### A. 3D 场景碰撞系统（web/src/scene/obstacles.ts）

**完整度: 高 -- 已实现并集成到 OfficeScene 中**

- **碰撞体类型**: 圆形（Circle）+ 矩形（Rectangle，AABB 轴对齐包围盒）
- **碰撞体数据**: 从工位布局数据动态生成，包括：
  - 桌面（矩形）、桌臂（矩形）、椅子（圆形）
  - 隔板（矩形）、植物（圆形）、会议区桌椅
  - 墙壁（矩形，左墙/右墙/后墙）
- **避障算法**: `moveWithAvoidance()` 函数
  - 多次迭代（最多 6 次）碰撞修正
  - 圆形碰撞: 径向推出（计算中心距，push 到半径外）
  - 矩形碰撞: 推到最近边（计算最短重叠方向）
  - 其他 Agent 视为动态圆形障碍物
  - 支持 `excludeOwner` 排除自身工位的障碍物
  - 边界约束（墙壁范围）
- **使用位置**: OfficeScene.ts 中所有 Agent 移动（行走、去会议、去休闲区、回家）都经过 `moveWithAvoidance()`

**特点**: 这是滑动式避障（slide along obstacles），不是寻路算法。Agent 朝目标点直线前进，碰到障碍物时沿表面滑动。

#### B. 2D 像素引擎寻路系统（web/src/office/layout/tileMap.ts）

**完整度: 中等 -- BFS 寻路已实现，但未与 3D 场景集成**

- **寻路算法**: BFS（广度优先搜索），4 方向（上下左右，不含对角线）
- **地图表示**: 瓦片网格（TileType：WALL/FLOOR/VOID）
- **通行判断**: `isWalkable()` -- 检查瓦片类型 + 家具阻挡
- **路径返回**: 从起点到终点的瓦片坐标序列（不含起点，含终点）
- **限制**: 仅适用于 2D 网格，不支持 3D 空间；不支持动态避障

### 7.2 已安装但未使用的物理引擎

项目的 `web/node_modules/` 中已安装了 `@dimforge/rapier3d-compat`（Rapier 3D 物理引擎），但**没有任何源码文件导入或使用它**。

Rapier 3D 能力包括：
- 刚体物理模拟
- 碰撞检测（精确的几何碰撞）
- 角色控制器（KinematicCharacterController）
- 关节约束
- 物理场景查询（射线检测等）

### 7.3 能力差距与缺失

| 能力 | 当前状态 | 缺失描述 |
|------|---------|---------|
| **3D 碰撞检测** | 已有（滑动式） | 使用圆形/矩形碰撞体，精度有限 |
| **3D 避障** | 已有（推挤式） | 无全局路径规划，Agent 可能卡在死角 |
| **3D 寻路** | **缺失** | 没有导航网格（NavMesh）或 A* 算法 |
| **物理模拟** | **缺失** | Rapier 已安装但未使用，无物理交互 |
| **2D 寻路** | 已有（BFS） | 仅限瓦片地图，未与 3D 集成 |
| **动态避障** | 部分 | 其他 Agent 视为圆形障碍，但无预测/回避 |
| **路径平滑** | 缺失 | BFS 路径是直角折线，无平滑处理 |
| **导航网格生成** | 缺失 | 无法从 3D 模型自动生成可行走区域 |

### 7.4 当前避障的局限性

当前 `moveWithAvoidance()` 的实现有以下问题：

1. **无全局路径规划**: Agent 直线走向目标，遇到障碍物只能沿表面滑动。在复杂布局中（如需要绕过桌子才能到达另一侧），Agent 可能会陷入局部最小值（来回抖动）。

2. **无路径预测**: Agent 不考虑其他 Agent 的运动方向，可能出现"对头"然后互相推开的情况。

3. **迭代次数有限**: 最多 6 次碰撞修正，在密集障碍物区域可能不够。

4. **无分层避障**: 没有宏观路径（绕过房间）和微观避障（绕过桌子）的分层策略。

### 7.5 与"碰撞检测"和"AI 寻路避障"相关的计划文件

在 V1~V8 的计划文件中，**没有专门针对碰撞检测或寻路导航的计划**。这些功能是在 V8 的 3D 可视化开发过程中随需实现的，而非预先规划。

V8 计划中提到的 5 个页面（对话式需求提交、实时执行面板、任务管理、消耗仪表盘、历史会话）都是围绕"开发引擎的 Web 界面"设计的，不涉及物理引擎或 AI 寻路。

### 7.6 改进建议

如果要增强碰撞检测和寻路能力，以下是可行方向：

1. **短期 -- A* 寻路替代直线移动**:
   - 在 2D 平面（XZ 平面）上建立网格
   - 从 `buildObstacles()` 的障碍物数据生成不可通行区域
   - 实现 A* 算法找到绕过障碍物的路径
   - Agent 沿路径点移动，每步仍然调用 `moveWithAvoidance()` 做微调避障

2. **中期 -- NavMesh 导航网格**:
   - 使用 Three.js 的导航网格工具（如 three-pathfinding 库）
   - 从场景几何体自动生成可行走区域
   - 支持更自然的路径规划

3. **长期 -- 集成 Rapier 物理引擎**:
   - 利用已安装的 `@dimforge/rapier3d-compat`
   - 使用 KinematicCharacterController 做角色控制
   - 物理级别的碰撞检测（精确的凸包/凹包碰撞）
   - 射线检测（Raycast）用于视线判断等

---

## 八、项目质量评估

### 8.1 优势

1. **架构演进清晰**: V1-V8 每个版本有明确的计划文件，问题识别精准，解决方向正确
2. **多 Agent 协作模式成熟**: 7 个 Agent 分工明确，工具权限矩阵合理
3. **增量开发能力**: V6 引入的项目感知是核心能力，避免每次从零开始
4. **闭环修复**: 编译 -> 测试 -> 审查 -> 修复 -> 重验证，形成质量保障
5. **3D 可视化有特色**: 办公室场景让 Agent 协作变得直观可见

### 8.2 风险与问题

1. **代码量集中**: `autogen_engine.py` 已达 2063 行，承担了过多职责（Phase 逻辑 + Agent 管理 + CLI + 工具函数 + 上下文扫描），维护困难
2. **前端代码未完全清理**: 存在 ChatView.vue、HistoryView.vue 等未注册路由的页面
3. **LLM 输出不稳定**: MiMo 模型有时输出非 JSON 格式，导致解析失败
4. **测试覆盖为零**: 没有单元测试、集成测试、E2E 测试
5. **错误处理粗糙**: 很多 except 块只 pass 或 print，不做恢复
6. **依赖注入不彻底**: 全局变量（`_agents_cache`、`_session_usage`）在并发场景下可能有竞争

### 8.3 代码统计

| 文件/目录 | 类型 | 代码量 |
|-----------|------|--------|
| autogen_engine.py | Python | 2063 行 |
| tools.py | Python | 325 行 |
| code_writer.py | Python | 260 行 |
| scheduler.py | Python | 88 行 |
| task_runner.py | Python | 89 行 |
| cost_tracker.py | Python | 99 行 |
| config.py | Python | 88 行 |
| server/ | Python | ~300 行 |
| web/src/scene/ | TypeScript | ~1700 行 |
| web/src/office/ | TypeScript | ~1000 行 |
| web/src/views/ | Vue | ~2500 行 |
| **总计** | -- | **~7600 行** |

---

## 九、总结

DevEngine 是一个**有特色的多 Agent 自动化开发引擎**，从 V1 到 V8 经历了从"能跑"到"能看"的完整演进。它的核心价值在于：

1. **AI 驱动的自动化开发**: 从自然语言需求到可运行代码的端到端流程
2. **项目感知的增量开发**: 不覆盖已有代码，在现有基础上扩展
3. **闭环质量保障**: 编译-测试-审查-修复的自动化闭环
4. **3D 可视化**: 让 Agent 协作过程变得直观可见

当前最需要关注的改进方向：
- 重构 autogen_engine.py（拆分为多个模块）
- 增强 3D 场景的寻路能力（从滑动避障升级为 A* 寻路）
- 补充测试覆盖
- 稳定 LLM 输出格式（更强的 JSON 提取兜底）
