"""
24/7 守护进程 — 基于 Scheduler 的多任务并行

从 tasks.json 读取任务队列，调度执行，回写状态。
"""

import asyncio
import json
import logging
from datetime import datetime
from pathlib import Path

from server.task_store import (
    load_tasks_sync as load_tasks,
    save_tasks_sync as save_tasks,
    TASKS_FILE,
)

from .agents import create_all_agents
from .pipeline import run_dev, _clear_all_agent_status

logger = logging.getLogger("devengine")


async def run_daemon(max_concurrent: int = 2):
    """V7 守护进程 — 基于 Scheduler 的多任务并行"""
    from scheduler import TaskScheduler, next_task_by_priority

    scheduler = TaskScheduler(max_concurrent=max_concurrent)

    print(f"""
╔══════════════════════════════════════════════════════════════╗
║       DevEngine V9 — AutoGen 多 Agent 开发引擎 (多任务并行)    ║
╚══════════════════════════════════════════════════════════════╝
  启动时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}
  引擎: AutoGen 0.10 + asyncio
  最大并发: {max_concurrent}
  任务文件: {TASKS_FILE}
""")

    # 预热：预创建所有 Agent（全局缓存，单任务 CLI 模式用）
    create_all_agents()

    # 启动时回收孤儿任务（进程重启时 processing 状态的任务没有对应 runner）
    tasks = load_tasks()
    orphan_fixed = 0
    for t in tasks:
        if t.get("status") == "processing":
            t["status"] = "failed"
            t["error"] = t.get("error") or "Orphaned task: process restarted while task was running"
            orphan_fixed += 1
    if orphan_fixed > 0:
        save_tasks(tasks)
        print(f"  🔄 回收 {orphan_fixed} 个孤儿任务 (processing → failed)")

    while True:
        try:
            tasks = load_tasks()

            # V7: 按优先级提交新任务
            for t in tasks:
                if t.get("status") == "pending" and t["id"] not in scheduler.runners:
                    if scheduler.available_slots > 0:
                        t["status"] = "processing"
                        t["started_at"] = datetime.now().isoformat()
                        save_tasks(tasks)
                        priority = t.get("priority", 0)
                        print(f"\n📋 提交任务: {t['name']} (优先级={priority})")
                        await scheduler.submit(
                            t["id"],
                            t["description"],
                            t.get("project_dir", ""),
                            priority,
                            t.get("name", ""),
                        )

            # V7: 同步完成状态回 tasks.json
            changed = False
            for t in tasks:
                runner = scheduler.runners.get(t["id"])
                if runner and runner.status in ("done", "failed", "cancelled"):
                    old_status = t.get("status")
                    if old_status != runner.status:
                        t["status"] = runner.status
                        t["completed_at"] = runner.completed_at
                        t["elapsed_seconds"] = runner.elapsed
                        if runner.error:
                            t["error"] = runner.error
                        # 任务结束（无论成功/失败）都清理 Agent 状态
                        _clear_all_agent_status()
                        if runner.result:
                            code_result = runner.result.get("code", {})
                            fe_files = code_result.get("frontend_files", [])
                            be_files = code_result.get("backend_files", [])
                            completeness = code_result.get("completeness", {})

                            t["result_summary"] = {
                                "plan": bool(runner.result.get("plan")),
                                "code_fe": len(fe_files) > 0 and completeness.get("fe_has_component", False),
                                "code_be": len(be_files) > 0 and completeness.get("be_has_controller", False),
                                "commit": bool(runner.result.get("commit_hash")),
                                "fe_file_count": len(fe_files),
                                "be_file_count": len(be_files),
                                "completeness": completeness,
                            }
                        changed = True
                        icon = "✅" if runner.status == "done" else "❌"
                        print(f"  {icon} 任务完成: {t.get('name', t['id'])} ({runner.elapsed:.1f}s)")
            if changed:
                save_tasks(tasks)

            # V7: 状态面板
            summary = scheduler.get_summary()
            print(f"\r⏳ {datetime.now().strftime('%H:%M:%S')} "
                  f"并发: {summary['running']}/{summary['max_concurrent']} | "
                  f"完成: {summary['done']} | "
                  f"失败: {summary['failed']} | "
                  f"等待: {sum(1 for t in tasks if t.get('status') == 'pending')}",
                  end="", flush=True)

            await asyncio.sleep(10)

        except KeyboardInterrupt:
            print("\n\n🛑 安全退出 DevEngine...")
            break
        except Exception as e:
            print(f"\n⚠️ 异常: {type(e).__name__}: {e}")
            import traceback
            traceback.print_exc()
            await asyncio.sleep(30)
