# DevEngine V8 迭代计划 — 用户界面

## 项目路径
`D:\code\DevEngine\`

## V7 现状 & 核心不足

V7 实现了多项目并行调度，但交互方式只有命令行（CLI），没有可视化界面。

### 问题 1：纯 CLI 体验差
- `python autogen_engine.py run "需求"` 没有实时进度展示
- `python autogen_engine.py status` 只有文字表格
- 提交需求需要记命令参数
- 看不到 Agent 正在做什么、调用了什么工具

### 问题 2：没有对话交互
- 不能在运行中追问、调整需求
- 不能中途暂停/取消任务
- 不能查看和复用历史需求

### 问题 3：消耗不可视
- Token 用量只有数字，没有趋势图
- 不知道哪个 Agent 最耗 Token
- 不知道当前时段的费率倍率

---

## V8 目标：友好的应用/Web 界面

### 方案选择

| 方案 | 技术栈 | 优点 | 缺点 |
|------|--------|------|------|
| **A. Web 界面（推荐）** | FastAPI + Vue 3 | 跨平台、可远程访问、用户已有 Vue 经验 | 需要前后端分离 |
| B. Electron 桌面应用 | Electron + Vue | 原生体验 | 打包复杂、体积大 |
| C. Textual TUI | Python Textual | 轻量、用户熟悉 | 功能有限、不直观 |

**推荐方案 A**：FastAPI 后端 + Vue 3 前端（用户已有 Vue 3 + Element Plus 经验）。

---

## V8 界面设计

### 页面 1: 对话式需求提交

```
┌─────────────────────────────────────────────┐
│  DevEngine V8                    [设置] [用户] │
├─────────────────────────────────────────────┤
│                                             │
│  💬 描述你的需求：                              │
│  ┌─────────────────────────────────────┐    │
│  │ 开发一个用户管理CRUD模块，              │    │
│  │ 包含用户注册、登录、信息修改功能         │    │
│  │                                     │    │
│  └─────────────────────────────────────┘    │
│                                             │
│  📁 项目目录: [D:/code/my-project] [浏览]     │
│  ⚡ 优先级:   [普通 ▼]                        │
│                                             │
│  [🚀 提交开发]  [📋 查看历史需求]              │
│                                             │
│  ── 最近需求 ──────────────────────────────  │
│  • 用户管理CRUD        ✅ 完成 89s    [重新跑] │
│  • 订单管理功能         ✅ 完成 245s   [重新跑] │
│  • 商品搜索优化         🔄 运行中 120s  [取消]  │
└─────────────────────────────────────────────┘
```

### 页面 2: 任务执行实时面板

```
┌─────────────────────────────────────────────┐
│  📋 任务: 用户管理CRUD            [⏸ 暂停] [❌ 取消] │
├─────────────────────────────────────────────┤
│                                             │
│  进度 ████████████░░░░░░░░  65%   耗时 120s    │
│                                             │
│  ┌─ Phase 时间线 ─────────────────────────┐ │
│  │ ✅ Phase 0 (环境)     2s               │ │
│  │ ✅ Phase 1 (规划)     15s  API 契约 ✓   │ │
│  │ ✅ Phase 2 (编码)     45s  FE+BE 并行   │ │
│  │ 🔄 Phase 3 (验证)     进行中...         │ │
│  │ ⏳ Phase 4 (修复)     等待              │ │
│  │ ⏳ Phase 5 (提交)     等待              │ │
│  └────────────────────────────────────────┘ │
│                                             │
│  ┌─ Agent 活动 ──────────────────────────┐  │
│  │ 🔧 BackendCoder                        │  │
│  │   └─ write_file("UserController.java") ✅│  │
│  │   └─ write_file("UserService.java")    ✅│  │
│  │   └─ run_command("mvn compile")     🔄  │  │
│  │                                        │  │
│  │ 🔧 FrontendCoder                       │  │
│  │   └─ write_file("UserList.vue")        ✅│  │
│  │   └─ write_file("api/user.ts")         ✅│  │
│  └────────────────────────────────────────┘  │
│                                             │
│  ┌─ 文件变更 ──────────────────────────┐    │
│  │ + UserController.java  85 行          │    │
│  │ + UserService.java     120 行         │    │
│  │ + UserList.vue         290 行         │    │
│  │ + api/user.ts          63 行          │    │
│  │ = 共 4 个新增文件, 558 行              │    │
│  └──────────────────────────────────────┘    │
└─────────────────────────────────────────────┘
```

### 页面 3: 任务管理列表

```
┌─────────────────────────────────────────────┐
│  📊 任务管理                    [+ 新建任务]   │
├─────────────────────────────────────────────┤
│                                             │
│  筛选: [全部 ▼]  时段: 🌙 MiMo非高峰 0.8x     │
│                                             │
│  ┌─────┬──────────┬──────┬─────┬─────┬────┐ │
│  │ 状态 │ 需求      │ 耗时  │ 文件 │ 行数 │ 操作│ │
│  ├─────┼──────────┼──────┼─────┼─────┼────┤ │
│  │ 🔄  │ 商品搜索  │ 120s │  —   │  —   │ 查看│ │
│  │ ✅  │ 用户CRUD  │ 89s  │ 26  │3928 │ 查看│ │
│  │ ✅  │ 订单管理  │ 245s │ 31  │5120 │ 查看│ │
│  │ ❌  │ 支付集成  │ 300s │ 12  │1800 │ 重试│ │
│  │ ⏳  │ 报表功能  │  —   │  —   │  —   │ 取消│ │
│  └─────┴──────────┴──────┴─────┴─────┴────┘ │
│                                             │
│  并发: 1/2 运行 | 1 等待 | 3 完成 | 1 失败     │
└─────────────────────────────────────────────┘
```

### 页面 4: 消耗仪表盘

```
┌─────────────────────────────────────────────┐
│  💰 资源消耗                                 │
├─────────────────────────────────────────────┤
│                                             │
│  今日消耗                                    │
│  ┌─────────────┐ ┌─────────────┐            │
│  │ Token 总量   │ │ 估算费用     │            │
│  │   1,234,567 │ │   ¥2.34     │            │
│  │ ↑12% vs 昨天 │ │ MiMo 0.8x   │            │
│  └─────────────┘ └─────────────┘            │
│                                             │
│  ┌─ 各 Agent 消耗排行 ──────────────────┐   │
│  │                                      │   │
│  │ BackendCoder   ████████████  42%     │   │
│  │ Planner        ██████       20%      │   │
│  │ CodeReviewer   █████        17%      │   │
│  │ FrontendCoder  ████         13%      │   │
│  │ Scaffold       ██            5%      │   │
│  │ Tester         █             3%      │   │
│  └──────────────────────────────────────┘   │
│                                             │
│  ┌─ 7天消耗趋势 ───────────────────────────┐ │
│  │  ▁▂▃▅▇█▅ (折线图)                      │ │
│  │  周一 周二 周三 周四 周五 周六 周日          │ │
│  └─────────────────────────────────────────┘ │
│                                             │
│  ┌─ 当前时段策略 ──────────────────────────┐ │
│  │  🌙 00:00-08:00  MiMo 非高峰 0.8x      │ │
│  │  下一个切换: 08:00 (3小时后)             │ │
│  │  建议非高峰跑大任务以节省费用             │ │
│  └─────────────────────────────────────────┘ │
└─────────────────────────────────────────────┘
```

### 页面 5: 历史会话

```
┌─────────────────────────────────────────────┐
│  📂 历史会话                    [🔍 搜索]     │
├─────────────────────────────────────────────┤
│                                             │
│  📅 今天                                     │
│  ├─ 用户管理CRUD     26文件 3928行  ¥0.85    │
│  ├─ 订单管理功能     31文件 5120行  ¥1.12    │
│  └─ 商品搜索优化     (运行中)                │
│                                             │
│  📅 昨天                                     │
│  ├─ 登录模块         18文件 2100行  ¥0.56    │
│  └─ 权限管理         22文件 3200行  ¥0.91    │
│                                             │
│  📅 本周                                     │
│  ├─ 商品CRUD         30文件 4500行  ¥1.05    │
│  └─ 数据导出         15文件 1800行  ¥0.43    │
│                                             │
│  [查看全部] [导出报告]                        │
└─────────────────────────────────────────────┘
```

---

## V8 技术架构

```
DevEngine/
├── autogen_engine.py     ← 核心引擎（已有）
├── scheduler.py          ← 任务调度器（V7 新增）
├── task_runner.py        ← 独立执行器（V7 新增）
├── cost_tracker.py       ← 消耗追踪（V7 新增）
├── server/               ← V8 新增：Web 后端
│   ├── __init__.py
│   ├── app.py            ← FastAPI 应用
│   ├── websocket.py      ← WebSocket 实时推送
│   ├── routes/
│   │   ├── tasks.py      ← 任务 CRUD API
│   │   ├── sessions.py   ← 会话管理 API
│   │   └── costs.py      ← 消耗统计 API
│   └── models.py         ← Pydantic 模型
├── web/                  ← V8 新增：Vue 3 前端
│   ├── package.json
│   ├── vite.config.ts
│   ├── src/
│   │   ├── views/
│   │   │   ├── ChatView.vue        ← 对话式需求提交
│   │   │   ├── TaskMonitor.vue      ← 实时执行面板
│   │   │   ├── TaskList.vue         ← 任务管理列表
│   │   │   ├── CostDashboard.vue    ← 消耗仪表盘
│   │   │   └── HistoryView.vue      ← 历史会话
│   │   ├── components/
│   │   │   ├── PhaseTimeline.vue    ← Phase 进度条
│   │   │   ├── AgentActivity.vue    ← Agent 活动流
│   │   │   ├── FileChanges.vue      ← 文件变更列表
│   │   │   └── CostChart.vue        ← 消耗趋势图
│   │   ├── composables/
│   │   │   ├── useWebSocket.ts      ← WebSocket 连接
│   │   │   └── useTask.ts           ← 任务状态管理
│   │   └── App.vue
│   └── index.html
├── agents/               ← Agent 配置（已有）
├── tools.py              ← 工具函数（已有）
├── config.py             ← Provider 配置（已有）
└── code_writer.py        ← Fallback（已有）
```

---

## V8 任务清单

### Task 1: FastAPI 后端骨架

**新增文件**: `server/app.py`

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="DevEngine V8", version="8.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],  # Vue dev server
    allow_methods=["*"],
    allow_headers=["*"],
)

# REST API
app.include_router(tasks_router, prefix="/api/tasks")
app.include_router(sessions_router, prefix="/api/sessions")
app.include_router(costs_router, prefix="/api/costs")

# WebSocket
@app.websocket("/ws/tasks")
async def task_websocket(websocket: WebSocket):
    """实时推送任务状态变更"""
    await websocket.accept()
    while True:
        status = scheduler.get_status()
        await websocket.send_json(status)
        await asyncio.sleep(2)
```

### Task 2: 任务 API

**新增文件**: `server/routes/tasks.py`

```
POST   /api/tasks              ← 提交新需求
GET    /api/tasks              ← 获取任务列表（支持筛选）
GET    /api/tasks/:id          ← 获取任务详情
POST   /api/tasks/:id/cancel   ← 取消任务
POST   /api/tasks/:id/retry    ← 重试失败任务
GET    /api/tasks/:id/files    ← 获取生成的文件列表
GET    /api/tasks/:id/report   ← 获取开发报告
```

### Task 3: 会话管理 API

**新增文件**: `server/routes/sessions.py`

```
GET    /api/sessions           ← 获取历史会话列表
GET    /api/sessions/:id       ← 获取会话详情
GET    /api/sessions/:id/files ← 获取会话关联的文件
```

### Task 4: 消耗统计 API

**新增文件**: `server/routes/costs.py`

```
GET    /api/costs/summary      ← 今日/本周/本月消耗汇总
GET    /api/costs/by-agent     ← 按 Agent 分组统计
GET    /api/costs/trend         ← 7天消耗趋势
GET    /api/costs/by-model     ← 按模型分组统计
```

### Task 5: WebSocket 实时推送

**新增文件**: `server/websocket.py`

推送事件：
- `task_started` — 任务开始执行
- `phase_changed` — Phase 切换
- `agent_action` — Agent 调用工具（write_file / run_command 等）
- `file_created` — 新文件写入
- `build_result` — 编译/构建结果
- `task_completed` — 任务完成
- `cost_update` — Token 消耗更新

### Task 6: Vue 3 前端骨架

**新增文件**: `web/`

初始化 Vue 3 + TypeScript + Element Plus + Vite 项目：
```bash
cd D:/code/DevEngine/web
npm create vite@latest . -- --template vue-ts
npm install element-plus axios @vueuse/core
```

### Task 7: 对话式需求提交页

**新增文件**: `web/src/views/ChatView.vue`

- 输入框 + 项目目录选择 + 优先级下拉
- 提交后跳转到 TaskMonitor
- 底部显示最近需求历史

### Task 8: 实时执行面板

**新增文件**: `web/src/views/TaskMonitor.vue`

- Phase 时间线（竖向，显示每个 Phase 的状态和耗时）
- Agent 活动流（实时滚动，显示工具调用）
- 文件变更列表（新增/修改的文件）
- WebSocket 连接实时更新

### Task 9: 消耗仪表盘

**新增文件**: `web/src/views/CostDashboard.vue`

- 今日 Token 总量 + 估算费用
- Agent 消耗排行（横向柱状图）
- 7 天消耗趋势（折线图，用 ECharts）
- 当前时段策略显示

### Task 10: 历史会话页 + 集成启动

**新增文件**: `web/src/views/HistoryView.vue`

- 按日期分组显示历史任务
- 点击查看详情/报告
- 导出功能

**集成启动**：
```bash
# 一键启动（后端 + 前端 + 引擎守护）
python autogen_engine.py serve

# 或分别启动
python autogen_engine.py api      # FastAPI 后端 (localhost:8000)
cd web && npm run dev             # Vue 前端 (localhost:5173)
python autogen_engine.py start    # 引擎守护进程
```

---

## 技术选型

| 组件 | 技术 | 版本 |
|------|------|------|
| 后端框架 | FastAPI | 0.115+ |
| 前端框架 | Vue 3 + TypeScript | 3.4+ |
| UI 组件库 | Element Plus | 2.5+ |
| 构建工具 | Vite | 5+ |
| 图表库 | ECharts | 5+ |
| WebSocket | FastAPI WebSocket + @vueuse/core | — |

## 技术约束

1. **Python 3.12**
2. **pip 镜像**: 清华
3. **npm 镜像**: 可选淘宝镜像
4. **不动已有核心文件**（autogen_engine.py 的 Phase 逻辑不动）
5. **server/ 只做薄层 API**，不重复业务逻辑
6. **web/ 独立 SPA**，通过 REST + WebSocket 与后端通信
7. **向后兼容**：CLI 模式不受影响
8. **代码注释用中文**

## V7 → V8 核心对比

| 维度 | V7 | V8 |
|------|----|----|
| 交互方式 | CLI 命令行 | **Web 界面（对话式）** |
| 实时状态 | 文字打印 | **WebSocket 实时推送 + 可视化面板** |
| 任务管理 | JSON 文件 + CLI | **Web CRUD + 拖拽排序** |
| 消耗展示 | 无 | **仪表盘 + 趋势图 + Agent 排行** |
| 会话历史 | tasks.json | **按日期分组 + 搜索** |
| 启动方式 | `python autogen_engine.py start` | **`python autogen_engine.py serve`（一键启动）** |

## 文件变更总结

| 文件/目录 | 变更类型 | 说明 |
|-----------|---------|------|
| `server/` | 新增 | FastAPI 后端（~300 行） |
| `web/` | 新增 | Vue 3 前端（~1500 行） |
| `autogen_engine.py` | 小改 | 增加 `serve` / `api` CLI 命令 |
| 其余文件 | 不动 | — |

## 验收标准

```bash
# 1. 启动
python autogen_engine.py serve
# 浏览器打开 http://localhost:5173

# 2. 功能验收
# - 能通过对话框提交需求 ✅
# - 提交后看到实时 Phase 进度 ✅
# - Agent 工具调用实时展示 ✅
# - 任务列表筛选/取消/重试 ✅
# - 消耗仪表盘显示 Token 用量 ✅
# - 历史会话按日期分组 ✅
# - CLI 模式仍正常工作 ✅
```

## 风险评估

1. **前端工作量较大？**
   - 方案：5 个页面可以分期交付。先做 ChatView + TaskMonitor（核心），
     CostDashboard 和 HistoryView 后续迭代。

2. **WebSocket 连接不稳定？**
   - 方案：用 `@vueuse/core` 的 `useWebSocket` 自动重连。
   - 降级：如果 WebSocket 断了，前端定时轮询 REST API（3秒间隔）。

3. **引擎事件如何传递给 WebSocket？**
   - 方案：在 `run_dev` 的关键位置发送事件到 asyncio.Queue，
     WebSocket 消费者从队列读取并推送。

4. **部署复杂度？**
   - 方案：开发模式 `serve` 一键启动。生产模式可以 docker-compose 或 systemd。
