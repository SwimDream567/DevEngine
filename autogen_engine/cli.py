"""
CLI 入口 — 命令行界面

支持 serve/api/start/run/submit/list/status/agents 子命令。
"""

import asyncio
import json
import sys
from datetime import datetime

from server.task_store import (
    load_tasks_sync as load_tasks,
    save_tasks_sync as save_tasks,
)

from .agents import AGENT_CONFIG, _get_time_slot, create_all_agents
from .pipeline import run_dev
from .daemon import run_daemon


def main():
    if len(sys.argv) < 2:
        print("""
DevEngine V9 — AutoGen 多 Agent 并行开发引擎 (Web 界面)

用法:
  python autogen_engine.py serve                                  一键启动（API + 守护进程）
  python autogen_engine.py api                                    仅启动 FastAPI 后端
  python autogen_engine.py start [--concurrent N]                 启动 24/7 守护进程（多任务并行）
  python autogen_engine.py run <requirement> [--project DIR]      单次执行开发流程
  python autogen_engine.py submit <name> <desc> [--project DIR] [--priority N]  提交新任务
  python autogen_engine.py list                                   查看任务队列
  python autogen_engine.py status                                 任务状态面板
  python autogen_engine.py agents                                 显示已配置的 Agent

示例:
  python autogen_engine.py serve                                  # 一键启动
  python autogen_engine.py run "开发一个用户CRUD模块" --project D:/code/TestUserCRUD
  python autogen_engine.py submit "紧急修复" "修复登录bug" --priority 10 --project D:/code/hotfix
        """)
        sys.exit(1)

    cmd = sys.argv[1]

    if cmd == "start":
        max_concurrent = 2
        if "--concurrent" in sys.argv:
            idx = sys.argv.index("--concurrent")
            if idx + 1 < len(sys.argv):
                max_concurrent = int(sys.argv[idx + 1])
        asyncio.run(run_daemon(max_concurrent=max_concurrent))

    elif cmd == "run":
        if len(sys.argv) < 3:
            print("❌ 用法: python autogen_engine.py run <requirement> [--project DIR]")
            sys.exit(1)

        requirement = sys.argv[2]
        project_dir = None

        if "--project" in sys.argv:
            idx = sys.argv.index("--project")
            if idx + 1 < len(sys.argv):
                project_dir = sys.argv[idx + 1]

        result = asyncio.run(run_dev(requirement, project_dir))
        print(json.dumps(result, ensure_ascii=False, indent=2)[:3000])

    elif cmd == "submit":
        if len(sys.argv) < 4:
            print("❌ 用法: python autogen_engine.py submit <name> <description> [--project DIR] [--priority N]")
            sys.exit(1)

        name = sys.argv[2]
        description = sys.argv[3]
        project_dir = None
        priority = 0

        if "--project" in sys.argv:
            idx = sys.argv.index("--project")
            if idx + 1 < len(sys.argv):
                project_dir = sys.argv[idx + 1]

        if "--priority" in sys.argv:
            idx = sys.argv.index("--priority")
            if idx + 1 < len(sys.argv):
                priority = int(sys.argv[idx + 1])

        tasks = load_tasks()
        new_task = {
            "id": f"task_{datetime.now().strftime('%Y%m%d_%H%M%S')}",
            "name": name,
            "description": description,
            "status": "pending",
            "priority": priority,
            "created_at": datetime.now().isoformat(),
        }
        if project_dir:
            new_task["project_dir"] = project_dir

        tasks.append(new_task)
        save_tasks(tasks)
        print(f"📤 任务已提交: {new_task['name']}")
        print(f"   ID: {new_task['id']}")
        print(f"   描述: {new_task['description'][:60]}...")
        print(f"   优先级: {priority}")
        if project_dir:
            print(f"   项目目录: {project_dir}")

    elif cmd == "list":
        tasks = load_tasks()
        if not tasks:
            print("📭 任务队列为空")
        else:
            print(f"\n📋 共 {len(tasks)} 个任务:")
            print("-" * 75)
            print(f"  {'状态':<4} {'名称':<20} {'优先级':<6} {'耗时':<8} {'项目':<20}")
            print("-" * 75)
            icons = {"pending": "⏳", "processing": "🔄", "done": "✅", "failed": "❌"}
            for t in tasks:
                icon = icons.get(t.get("status", ""), "?")
                name = t.get('name', '')[:18]
                prio = str(t.get("priority", 0))
                elapsed = t.get("elapsed_seconds", "")
                elapsed_str = f"{elapsed:.1f}s" if elapsed else "--"
                proj = (t.get("project_dir") or "")[-20:]
                print(f"  {icon}  {name:<20} P={prio:<4} {elapsed_str:<8} {proj}")
        print()

    elif cmd == "status":
        tasks = load_tasks()
        slot = _get_time_slot()
        slot_labels = {
            "mimo_off_peak": "🌙 MiMo非高峰 0.8x",
            "glm_promo":     "☀️ GLM非高峰 1x",
            "glm_peak":      "🔥 GLM高峰 避开!",
        }

        status_counts = {}
        for t in tasks:
            s = t.get("status", "unknown")
            status_counts[s] = status_counts.get(s, 0) + 1

        running = status_counts.get("processing", 0)
        waiting = status_counts.get("pending", 0)
        done = status_counts.get("done", 0)
        failed = status_counts.get("failed", 0)

        print(f"""
╔══════════════════════════════════════════════════╗
║     DevEngine V9 — 任务状态面板                    ║
╠══════════════════════════════════════════════════╣
║  时段: {slot_labels.get(slot, slot):<38}║
║  运行: {running} | 等待: {waiting} | 完成: {done} | 失败: {failed}{' ' * max(0, 16 - len(str(running)) - len(str(waiting)) - len(str(done)) - len(str(failed)))}║
╠──────────────────────────────────────────────────╣""")

        icons = {"pending": "⏳", "processing": "🔄", "done": "✅", "failed": "❌"}
        for t in tasks[:10]:
            icon = icons.get(t.get("status", ""), "?")
            name = t.get("name", t.get("id", ""))[:20]
            elapsed = t.get("elapsed_seconds")
            elapsed_str = f"{elapsed:.0f}s" if elapsed else "--"
            proj = (t.get("project_dir") or "")[:25]
            prio = t.get("priority", 0)
            print(f"║  {icon} {name:<20} P={prio:<2} {elapsed_str:<6} {proj:<25}║")

        if len(tasks) > 10:
            print(f"║  ... 还有 {len(tasks) - 10} 个任务{' ' * 33}║")
        print(f"╚══════════════════════════════════════════════════╝")

    elif cmd == "api":
        import uvicorn
        print("🌐 启动 FastAPI 后端 (http://localhost:8000) ...")
        uvicorn.run("server.app:app", host="0.0.0.0", port=8000, reload=True)

    elif cmd == "serve":
        import uvicorn
        print("🌐 启动 DevEngine V9 (API + 守护进程) ...")
        print("   API: http://localhost:8000")
        print("   前端: cd web && npm run dev (http://localhost:5173)")
        import threading
        daemon_thread = threading.Thread(
            target=lambda: asyncio.run(run_daemon(max_concurrent=2)),
            daemon=True,
        )
        daemon_thread.start()
        uvicorn.run("server.app:app", host="0.0.0.0", port=8000, reload=False)

    elif cmd == "agents":
        from config import PROVIDERS
        slot = _get_time_slot()
        slot_labels = {
            "mimo_off_peak": "MiMo非高峰 00-08",
            "glm_promo":     "GLM非高峰 08-14,18-24",
            "glm_peak":      "GLM高峰 14-18",
        }
        print(f"\n🤖 已配置的 AutoGen Agents [当前: {slot_labels.get(slot, slot)}]")
        print("=" * 105)
        print(f"  {'Agent':<16} │ {'00-08 MiMo非高峰':<20} │ {'08-14/18-24 GLM1x':<20} │ {'14-18 GLM高峰':<20} │ 说明")
        print("-" * 105)
        for key, cfg in AGENT_CONFIG.items():
            s1 = cfg["providers"]["mimo_off_peak"]
            s2 = cfg["providers"]["glm_promo"]
            s3 = cfg["providers"]["glm_peak"]
            def _fmt(r):
                p = PROVIDERS.get(r["provider_id"])
                return f"{p.name[:4]}/{r['model']}" if p else r["provider_id"]
            c1 = "►" if slot == "mimo_off_peak" else " "
            c2 = "►" if slot == "glm_promo" else " "
            c3 = "►" if slot == "glm_peak" else " "
            print(f"  {cfg['name']:<16} │{c1}{_fmt(s1):<19} │{c2}{_fmt(s2):<19} │{c3}{_fmt(s3):<19} │ {cfg['description']}")
        print(f"\n  ► = 当前激活时段")
        print(f"  GLM-5.1: 非高峰1x(限时至6月底), 高峰3x(避开!)")
        print(f"  GLM-4.7 / GLM-4.5-Air: 始终1x")
        print()

    else:
        print(f"❌ 未知命令: {cmd}")
        print("   运行 python autogen_engine.py 查看帮助")
        sys.exit(1)


if __name__ == "__main__":
    main()
