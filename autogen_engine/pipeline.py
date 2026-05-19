"""
主工作流 — run_dev 编排 + Agent 状态管理

6 Phase 完整流程：上下文 → 规划 → 骨架+编码 → 验证 → 修复 → 提交
"""

import asyncio
import json
import logging
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Optional

from code_writer import CodeWriter

from .agents import create_all_agents, _agent_factory_var, _get_time_slot
from .project_context import _count_file_changes
from .phases import (
    phase_env_check, phase_plan, phase_scaffold, phase_code_parallel,
    phase_validate_and_test, phase_iterate, phase_commit, phase_report,
)
from . import helpers as _helpers
from .helpers import (
    _session_usage, _session_cost_by_model,
    _all_pass, _save_cost_snapshot,
)

logger = logging.getLogger("devengine")

# Agent 实时状态文件
_AGENT_STATUS_FILE = Path(__file__).parent.parent / "agent_status.json"


def _set_agent_status(agent_key: str, action: str):
    """写入单个 Agent 的当前动作到状态文件"""
    try:
        status = {}
        if _AGENT_STATUS_FILE.exists():
            status = json.loads(_AGENT_STATUS_FILE.read_text(encoding="utf-8"))
        status[agent_key] = {"status": "working" if action else "idle", "action": action}
        _AGENT_STATUS_FILE.write_text(json.dumps(status, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError as e:
        logger.debug("写入 Agent 状态失败: %s", e)


def _clear_all_agent_status():
    """清空所有 Agent 状态"""
    try:
        _AGENT_STATUS_FILE.write_text("{}", encoding="utf-8")
    except OSError as e:
        logger.debug("清空 Agent 状态失败: %s", e)


async def run_dev(requirement: str, project_dir: Optional[str] = None,
                  agent_factory=None, task_name: str = "") -> dict:
    """执行一次完整的 AutoGen 多 Agent 并行开发流程

    V7: 支持 agent_factory 参数（TaskRunner 注入独立 Agent 缓存）。
    通过 ContextVar 实现，Phase 函数无需修改。
    """
    start = datetime.now()

    # 重置全局 Token 用量累加器
    _session_usage["prompt_tokens"] = 0
    _session_usage["completion_tokens"] = 0
    _session_usage["calls"] = 0
    _session_cost_by_model.clear()
    _helpers._cost_file_path = Path(__file__).parent.parent / "costs.json"

    # V7: 设置 Agent 工厂到 ContextVar（asyncio 协程隔离）
    factory_token = None
    if agent_factory:
        factory_token = _agent_factory_var.set(agent_factory)

    # 确定项目目录
    if not project_dir:
        safe_name = re.sub(r'[\n\r\t#/\\:*?<>|"\s]', '_', task_name or requirement[:20]).strip('_')[:30]
        _cfg_path = Path(__file__).parent.parent / "dev_config.json"
        try:
            _cfg = json.loads(_cfg_path.read_text(encoding="utf-8"))
            _output_dir = _cfg.get("output_dir", "D:/code/projects")
        except (json.JSONDecodeError, OSError) as e:
            logger.debug("读取 dev_config.json 失败，使用默认输出目录: %s", e)
            _output_dir = "D:/code/projects"
        project_dir = f"{_output_dir}/{safe_name}"

    # 打印 Banner
    print(f"""
╔══════════════════════════════════════════════════════════════╗
║     DevEngine V9 — AutoGen 多 Agent ⚡ 并行开发引擎          ║
╚══════════════════════════════════════════════════════════════╝
  需求：{requirement[:80]}
  项目：{project_dir}
  时间：{start.strftime('%Y-%m-%d %H:%M:%S')}
  引擎：AutoGen 0.10 (AgentChat) + asyncio.gather 并行
  版本：V9 (项目感知 + 增量开发 + 多任务并行 + Web 界面)
""")

    # 连接 MCP 服务器并注入工具
    try:
        from mcp_manager import get_mcp_manager
        from .agents import TOOL_REGISTRY
        _mcp = get_mcp_manager()
        _mcp.load_config()
        _mcp_result = await _mcp.connect_all()
        if _mcp_result["connected"] > 0:
            _mcp_count = _mcp.register_tools_to_registry(TOOL_REGISTRY)
            print(f"  🔧 MCP: {_mcp_result['connected']} 个服务器已连接，{_mcp_count} 个工具已注册")
    except ImportError:
        pass
    except Exception as e:
        print(f"  ⚠️ MCP 连接失败: {e}")

    # 预创建所有 Agent
    agents = create_all_agents()

    # 初始化代码写入器
    writer = CodeWriter(project_dir)
    task_key = f"task_{start.strftime('%Y%m%d_%H%M%S')}"

    # Phase 0: 项目上下文采集
    _set_agent_status("planner", "项目上下文采集")
    ctx = await phase_env_check(project_dir)

    # Phase 1: 规划
    _set_agent_status("planner", "需求分析 + API 契约设计")
    plan = await phase_plan(requirement, writer, ctx)
    api_contract = plan.get("api_contract", "")
    _set_agent_status("planner", "")
    _save_cost_snapshot(task_key)

    # Phase 2: 骨架 + 编码
    _set_agent_status("scaffold", "生成项目骨架")
    scaffold_files = await phase_scaffold(requirement, writer, ctx)
    _set_agent_status("scaffold", "")

    _set_agent_status("backend_coder", "Spring Boot 后端开发")
    _set_agent_status("frontend_coder", "Vue 3 前端开发")
    code = await phase_code_parallel(api_contract, requirement, writer, ctx)
    _set_agent_status("backend_coder", "")
    _set_agent_status("frontend_coder", "")
    _save_cost_snapshot(task_key)

    # Phase 3: 全并行验证
    _set_agent_status("api_tester", "API 接口测试")
    _set_agent_status("ui_tester", "UI 端到端测试")
    _set_agent_status("reviewer", "代码质量审查")
    validation = await phase_validate_and_test(api_contract, code, project_dir, writer, ctx)
    _save_cost_snapshot(task_key)

    tests = {
        "api_test": validation.get("api_test", ""),
        "ui_test": validation.get("ui_test", ""),
        "review": validation.get("review", ""),
    }

    # Phase 4: 闭环修复
    iterate_result = await phase_iterate(validation, tests, api_contract, project_dir, writer, ctx)
    _save_cost_snapshot(task_key)

    # Phase 5: 提交 + 报告
    _set_agent_status("planner", "Git 提交 + 开发报告")
    written_files = writer.get_written_files()
    commit_hash = await phase_commit(project_dir, requirement, written_files)
    elapsed = (datetime.now() - start).total_seconds()
    dev_report = await phase_report(project_dir, requirement, plan, code, tests,
                                    iterate_result, commit_hash, elapsed, writer)

    # 文件变更统计
    change_stats = _count_file_changes(project_dir)
    new_count = len(change_stats["new"])
    modified_count = len(change_stats["modified"])

    # 输出总结
    _clear_all_agent_status()

    # Token 用量统计
    try:
        _save_cost_snapshot(task_key)
        total_usage = dict(_session_usage)
        if total_usage["calls"] > 0:
            print(f"  📊 Token 用量: {total_usage['prompt_tokens']:,} prompt + {total_usage['completion_tokens']:,} completion ({total_usage['calls']} calls)")
            for model, data in _session_cost_by_model.items():
                print(f"    ├─ {model}: {data['prompt_tokens']:,} + {data['completion_tokens']:,} ({data['calls']} calls)")
    except Exception as e:
        print(f"  ⚠️ Token 统计失败: {e}")

    print(f"\n{'='*60}")
    print(f"✅ 开发完成！总耗时: {elapsed:.1f} 秒")
    print(f"{'='*60}")

    if ctx.is_new_project:
        project_mode = "🆕 新建项目"
    else:
        project_mode = f"📂 增量开发: +{new_count} 新文件, ~{modified_count} 修改文件"

    print(f"""
  📊 执行摘要:
  ├─ 模式:             {project_mode}
  ├─ Phase 0 (上下文):  ✅ {'新项目' if ctx.is_new_project else f'{', '.join(ctx.tech_stack)}, {ctx.file_count} 个文件'}
  ├─ Phase 1 (规划):   ✅ Planner 完成
  ├─ Phase 2 (编码):   ✅ {"骨架跳过 + " if not scaffold_files else "骨架生成 + "}Frontend + Backend 并行
  ├─ Phase 3 (验证):   {"✅ 编译+测试+审查通过" if _all_pass(validation, tests) else "⚠️ 部分检查失败"}
  ├─ Phase 4 (修复):   {"✅ " + str(iterate_result['rounds']) + " 轮修复" if iterate_result.get('fixed') else "⏭️ 无需修复" if iterate_result.get('rounds', 0) == 0 else "⚠️ 修复未完全通过"}
  ├─ Phase 5 (提交):   ✅ Git commit {commit_hash[:8] if commit_hash else "跳过"}
  └─ 报告:            ✅ 开发报告已生成

  📁 写入文件: {len(written_files)} 个
  📊 代码行数: {validation.get('total_lines', 0)} 行
""")

    result = {
        "engine": "AutoGen 0.10",
        "version": "V9",
        "mode": "项目感知 + 增量开发 + 闭环修复 + Agent 状态隔离",
        "agents_used": list(agents.keys()),
        "requirement": requirement,
        "project_dir": project_dir,
        "project_context": {
            "is_new": ctx.is_new_project,
            "tech_stack": ctx.tech_stack,
            "file_count": ctx.file_count,
        },
        "plan": plan,
        "scaffold_files": scaffold_files,
        "code": code,
        "validation": validation,
        "tests": tests,
        "iterate": iterate_result,
        "commit_hash": commit_hash,
        "written_files": written_files,
        "change_stats": change_stats,
        "elapsed_seconds": elapsed,
        "timestamp": datetime.now().isoformat(),
    }

    # V7: 清理 ContextVar
    if factory_token:
        _agent_factory_var.reset(factory_token)

    return result
