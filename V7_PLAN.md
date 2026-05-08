# DevEngine V7 迭代计划 — 多项目并行 + 资源管控

## 项目路径
`D:\code\DevEngine\`

## V6 现状 & 核心不足

V6 实现了项目感知 + 增量开发，但只能串行处理任务（一次跑一个需求）。

### 问题 1：多项目不能并行
`run_daemon` 串行取 pending 任务一个一个跑：
```python
while True:
    pending = [t for t in tasks if t.get("status") == "pending"]
    task = pending[0]  # 只取第一个
    result = await run_dev(task["description"], project_dir)  # 阻塞
```

### 问题 2：全局 Agent 缓存冲突
`_agents_cache` 是全局字典，多个任务同时跑会争抢同一个 Agent 实例。
Task A 的 BackendCoder 和 Task B 的 BackendCoder 是同一个对象，对话历史交叉。

### 问题 3：没有并发限制
API 有 RPM/TPM 限制，不加控制会触发限流（MiMo 429、GLM 限速）。

### 问题 4：没有任务优先级
FIFO 先进先出，紧急任务无法插队。

---

## V7 核心改动：任务调度器 + 隔离引擎

### 架构变化

```
V6:
  Daemon → 串行取任务 → run_dev() → 一个一个跑

V7:
  Scheduler → 并发槽位(max=2) → TaskRunner(独立 Agent 缓存) → 多任务并行
                                        ↑
                                    Semaphore(API 限流)
```

---

## V7 任务清单

### Task 1: TaskRunner — 独立的任务执行器

**新增文件**: `task_runner.py`

每个并发任务创建独立的 TaskRunner，拥有自己的 Agent 缓存：

```python
class TaskRunner:
    """独立任务执行器 — 每个任务有自己的 Agent 缓存"""
    
    def __init__(self, task_id: str, requirement: str, project_dir: str):
        self.task_id = task_id
        self.requirement = requirement
        self.project_dir = project_dir
        self._agents_cache: dict[str, AssistantAgent] = {}
        self.status = "pending"       # pending / running / done / failed
        self.started_at: str | None = None
        self.completed_at: str | None = None
        self.elapsed: float = 0
        self.result: dict | None = None
        self.error: str | None = None
    
    def get_agent(self, key: str, force_recreate: bool = False) -> AssistantAgent:
        """获取 Agent（任务级别的缓存，不与其它任务共享）"""
        if force_recreate or key not in self._agents_cache:
            self._agents_cache[key] = create_agent(key)
        return self._agents_cache[key]
    
    async def run(self):
        """执行完整开发流程"""
        self.status = "running"
        self.started_at = datetime.now().isoformat()
        try:
            self.result = await run_dev(
                self.requirement,
                self.project_dir,
                agent_factory=self.get_agent,  # 注入独立的 Agent 工厂
            )
            self.status = "done"
        except Exception as e:
            self.status = "failed"
            self.error = str(e)
        finally:
            self.completed_at = datetime.now().isoformat()
            self.elapsed = (datetime.now() - datetime.fromisoformat(self.started_at)).total_seconds()
            self._agents_cache.clear()  # 释放 Agent 实例
```

### Task 2: run_dev 支持外部 Agent 工厂

**修改文件**: `autogen_engine.py`

`run_dev` 增加可选的 `agent_factory` 参数：

```python
async def run_dev(requirement, project_dir=None, agent_factory=None):
    """执行开发流程（V7：支持外部 Agent 工厂）"""
    
    # 如果有外部工厂（来自 TaskRunner），用它创建 Agent
    # 否则用全局缓存（单任务模式向后兼容）
    _get = agent_factory or get_agent
    
    # 后续所有 Phase 内部用 _get(key) 代替 get_agent(key)
    planner = _get("planner")
    scaffold = _get("scaffold")
    ...
```

这样单任务模式（CLI `run` 命令）继续用全局缓存，多任务模式用独立缓存。

### Task 3: Scheduler — 任务调度器

**新增文件**: `scheduler.py`

```python
class TaskScheduler:
    """任务调度器 — 管理并发槽位、优先级、API 限流"""
    
    def __init__(self, max_concurrent: int = 2):
        self.max_concurrent = max_concurrent
        self.runners: dict[str, TaskRunner] = {}     # task_id → TaskRunner
        self._semaphore = asyncio.Semaphore(max_concurrent)
        self._running_count = 0
    
    async def submit(self, task_id: str, requirement: str, project_dir: str,
                     priority: int = 0) -> str:
        """提交任务到调度器"""
        runner = TaskRunner(task_id, requirement, project_dir)
        runner.priority = priority
        self.runners[task_id] = runner
        
        # 异步启动（不阻塞）
        asyncio.create_task(self._run_with_semaphore(runner))
        return task_id
    
    async def _run_with_semaphore(self, runner: TaskRunner):
        """带并发限制的任务执行"""
        async with self._semaphore:
            self._running_count += 1
            try:
                await runner.run()
            finally:
                self._running_count -= 1
    
    def get_status(self) -> list[dict]:
        """获取所有任务状态"""
        return [
            {
                "task_id": r.task_id,
                "status": r.status,
                "priority": getattr(r, 'priority', 0),
                "elapsed": r.elapsed,
                "error": r.error,
            }
            for r in sorted(self.runners.values(), key=lambda x: -getattr(x, 'priority', 0))
        ]
    
    @property
    def available_slots(self) -> int:
        return self.max_concurrent - self._running_count
```

### Task 4: 优先级队列

**修改文件**: `scheduler.py`

```python
def _next_task(self, tasks: list[dict]) -> dict | None:
    """按优先级取下一个待执行任务"""
    pending = [t for t in tasks if t.get("status") == "pending"]
    if not pending:
        return None
    # priority 越大越优先，默认 0
    return sorted(pending, key=lambda x: -x.get("priority", 0))[0]
```

tasks.json 增加可选的 priority 字段：
```json
{
  "id": "task_20260504_001",
  "name": "紧急修复",
  "priority": 10,
  "status": "pending",
  ...
}
```

### Task 5: CLI submit 支持 --priority

**修改文件**: `autogen_engine.py`

```bash
python autogen_engine.py submit "紧急需求" "修复登录bug" --priority 10 --project D:/code/hotfix
python autogen_engine.py submit "普通需求" "新增报表功能" --project D:/code/report
```

### Task 6: Daemon 重写 — 基于 Scheduler

**修改文件**: `autogen_engine.py`

```python
async def run_daemon():
    """V7 守护进程 — 基于 Scheduler 的多任务并行"""
    scheduler = TaskScheduler(max_concurrent=2)  # 最多 2 个并行
    
    while True:
        tasks = load_tasks()
        
        # 提交新的 pending 任务
        for t in tasks:
            if t.get("status") == "pending" and t["id"] not in scheduler.runners:
                if scheduler.available_slots > 0:
                    t["status"] = "processing"
                    save_tasks(tasks)
                    await scheduler.submit(
                        t["id"], t["description"],
                        t.get("project_dir"),
                        t.get("priority", 0),
                    )
        
        # 同步完成状态回 tasks.json
        for t in tasks:
            runner = scheduler.runners.get(t["id"])
            if runner and runner.status == "done":
                t["status"] = "done"
                t["elapsed_seconds"] = runner.elapsed
                save_tasks(tasks)
            elif runner and runner.status == "failed":
                t["status"] = "failed"
                t["error"] = runner.error
                save_tasks(tasks)
        
        # 打印状态
        print(f"\r⏳ 运行: {scheduler._running_count}/{scheduler.max_concurrent} | "
              f"完成: {sum(1 for r in scheduler.runners.values() if r.status=='done')} | "
              f"等待: {sum(1 for t in tasks if t.get('status')=='pending')}", end="", flush=True)
        
        await asyncio.sleep(10)
```

### Task 7: API 用量追踪

**新增文件**: `cost_tracker.py`

追踪每个任务的 Token 消耗（从 AutoGen 的 model_client 获取）：

```python
class CostTracker:
    """API 用量追踪"""
    
    def __init__(self):
        self.usage: dict[str, dict] = {}   # task_id → {model: {tokens, cost}}
    
    def record(self, task_id: str, model: str, usage: dict):
        """记录一次 API 调用"""
        if task_id not in self.usage:
            self.usage[task_id] = {}
        if model not in self.usage[task_id]:
            self.usage[task_id][model] = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0}
        
        self.usage[task_id][model]["prompt_tokens"] += usage.get("prompt_tokens", 0)
        self.usage[task_id][model]["completion_tokens"] += usage.get("completion_tokens", 0)
        self.usage[task_id][model]["calls"] += 1
    
    def get_task_summary(self, task_id: str) -> dict:
        """获取任务级别的用量汇总"""
        ...
    
    def get_total_summary(self) -> dict:
        """获取全局用量汇总"""
        ...
```

### Task 8: status 命令增强

**修改文件**: `autogen_engine.py`

```bash
python autogen_engine.py status

# 输出：
╔══════════════════════════════════════════════════╗
║     DevEngine V7 — 任务状态面板                    ║
╠══════════════════════════════════════════════════╣
║  并发槽位: 1/2                                    ║
║  队列: 3 等待 | 1 运行 | 5 完成                    ║
╠──────────────────────────────────────────────────╣
║  🔄 [运行] 用户CRUD   120s  MiMo 0.8x            ║
║  ⏳ [P=10] 紧急修复   D:/code/hotfix             ║
║  ⏳ [P=0]  报表功能   D:/code/report             ║
║  ⏳ [P=0]  订单模块   D:/code/orders             ║
║  ✅ [完成] 登录模块   89s   26文件 3928行         ║
║  ✅ [完成] 商品管理   245s  31文件 5120行         ║
╚══════════════════════════════════════════════════╝
```

### Task 9: API 限流保护

**修改文件**: `autogen_engine.py` 或 `scheduler.py`

在 Agent 的 model_client 外包一层限流：

```python
# 全局 API 限流（跨任务共享）
_api_semaphore = asyncio.Semaphore(3)  # 最多 3 个并发 API 请求

async def _rate_limited_call(func, *args, **kwargs):
    async with _api_semaphore:
        return await func(*args, **kwargs)
```

或者更简单：在 `create_llm_client` 中设置 `max_retries=3` + `timeout=120` 已经有了，
V7 只需在 scheduler 层控制同时跑的任务数（max_concurrent=2），不并发太多就够。

### Task 10: 更新 README.md

V7 文档：多项目并行、优先级、CLI 用法、成本追踪。

---

## 技术约束

1. **Python 3.12**
2. **pip 镜像**: 清华
3. **不动 `.env`、`config.py`、`agents/` 目录**
4. **max_concurrent 默认 2**（不超过 3，避免 API 限流）
5. **TaskRunner 的 Agent 缓存任务结束后必须 clear**（释放内存）
6. **向后兼容**：单任务 `run` 命令不受影响
7. **代码注释用中文**

## V6 → V7 核心对比

| 维度 | V6 | V7 |
|------|----|----|
| 并发模式 | 串行（一次一个） | **多项目并行（可配置槽位）** |
| Agent 隔离 | 全局缓存（force_recreate） | **任务级别独立缓存** |
| 调度器 | 无（FIFO） | **Scheduler + 优先级队列** |
| API 限流 | 无 | **Semaphore 保护** |
| 用量追踪 | 无 | **CostTracker 记录 Token 消耗** |
| CLI | run/submit/list/agents | + **status**（任务面板）|

## 验收标准

```bash
# 测试 1: 单任务模式（向后兼容）
python autogen_engine.py run "开发用户CRUD" --project D:/code/test1

# 测试 2: 多任务并行
python autogen_engine.py submit "用户CRUD" "开发用户管理" --project D:/code/proj1
python autogen_engine.py submit "订单管理" "开发订单CRUD" --project D:/code/proj2
python autogen_engine.py submit "报表" "开发报表" --priority 10 --project D:/code/proj3
python autogen_engine.py start   # 启动守护进程
# 期望: proj1 和 proj2 并行执行，proj3 排队等空位

# 测试 3: status 命令
python autogen_engine.py status   # 显示任务面板
```
