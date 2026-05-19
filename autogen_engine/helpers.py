"""
辅助函数 — 超时、结果提取、Token 追踪、错误分类

无内部依赖，被 phases.py 和 pipeline.py 共用。
"""

import asyncio
import json
import logging
from pathlib import Path
from typing import Optional

from .agents import AGENT_CONFIG, _get_time_slot
from tools import extract_json_from_text

logger = logging.getLogger("devengine")


# ============================================================
# Token 用量累加器（每次 run_dev 开始时重置）
# ============================================================

_session_usage = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0}
_session_cost_by_model: dict[str, dict] = {}
_cost_file_path: Optional[Path] = None


async def _with_timeout(coro, name: str, seconds: int = 600):
    """带超时的协程包装器，防止单个 Agent 卡死阻塞整个流程"""
    try:
        return await asyncio.wait_for(coro, timeout=seconds)
    except asyncio.TimeoutError:
        print(f"  ⏰ {name} 超时（{seconds // 60} 分钟），跳过")
        return {"build": False, "valid_files": 0, "total_lines": 0} if "compile" in name else None


def _extract_result_text(result, agent_key: str = "") -> str:
    """从 Agent 运行结果中提取文本内容，同时累计 token 用量（全局 + 按模型）"""
    try:
        if hasattr(result, 'messages'):
            for msg in result.messages:
                usage = getattr(msg, 'models_usage', None)
                if usage is None:
                    continue
                usages = usage if isinstance(usage, list) else [usage]
                for u in usages:
                    prompt = getattr(u, 'prompt_tokens', 0) or 0
                    completion = getattr(u, 'completion_tokens', 0) or 0
                    if prompt == 0 and completion == 0:
                        continue
                    _session_usage["prompt_tokens"] += prompt
                    _session_usage["completion_tokens"] += completion
                    _session_usage["calls"] += 1
                    if agent_key and agent_key in AGENT_CONFIG:
                        cfg = AGENT_CONFIG[agent_key]
                        slot = _get_time_slot()
                        route = cfg.get("providers", {}).get(slot, {})
                        model_name = route.get("model", "unknown")
                        if model_name not in _session_cost_by_model:
                            _session_cost_by_model[model_name] = {
                                "prompt_tokens": 0, "completion_tokens": 0, "calls": 0,
                            }
                        _session_cost_by_model[model_name]["prompt_tokens"] += prompt
                        _session_cost_by_model[model_name]["completion_tokens"] += completion
                        _session_cost_by_model[model_name]["calls"] += 1
    except (AttributeError, TypeError) as e:
        logger.debug("累计 token 用量失败: %s", e)

    if hasattr(result, 'messages'):
        messages = result.messages
        if messages:
            last_msg = messages[-1]
            if hasattr(last_msg, 'content'):
                return last_msg.content
            return str(last_msg)
    elif isinstance(result, list) and result:
        last = result[-1]
        if hasattr(last, 'content'):
            return last.content
        return str(last)
    elif isinstance(result, str):
        return result
    else:
        return str(result)


def _extract_usage(result) -> dict:
    """从 Agent 运行结果中提取 token 用量统计"""
    usage = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0}
    try:
        if hasattr(result, 'messages'):
            for msg in result.messages:
                mu = getattr(msg, 'models_usage', None)
                if mu is None:
                    continue
                usages = mu if isinstance(mu, list) else [mu]
                for u in usages:
                    usage["prompt_tokens"] += getattr(u, 'prompt_tokens', 0) or 0
                    usage["completion_tokens"] += getattr(u, 'completion_tokens', 0) or 0
                    usage["calls"] += 1
    except (AttributeError, TypeError) as e:
        logger.debug("提取 token 用量失败: %s", e)
    return usage


def _save_cost_snapshot(task_key: str):
    """增量保存当前 token 用量到 costs.json（任务中途也调用，防止失败丢失数据）"""
    global _cost_file_path
    if not _cost_file_path:
        _cost_file_path = Path(__file__).parent.parent / "costs.json"
    try:
        costs = {}
        if _cost_file_path.exists():
            try:
                costs = json.loads(_cost_file_path.read_text(encoding="utf-8"))
            except (json.JSONDecodeError, OSError) as e:
                logger.debug("读取费用快照失败，将重新创建: %s", e)
        costs[task_key] = dict(_session_cost_by_model)
        _cost_file_path.parent.mkdir(parents=True, exist_ok=True)
        _cost_file_path.write_text(
            json.dumps(costs, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    except OSError as e:
        logger.warning("保存费用快照失败: %s", e)


def _format_contract(contract) -> str:
    """将 API 契约格式化为字符串"""
    if isinstance(contract, dict):
        return json.dumps(contract, ensure_ascii=False, indent=2)
    elif isinstance(contract, str):
        return contract
    else:
        return str(contract)


def _truncate(text: str, max_len: int) -> str:
    """截断长文本"""
    if len(text) <= max_len:
        return text
    return text[:max_len] + "\n...(截断)"


def _classify_build_errors(validation: dict, tests: dict) -> tuple[list, list]:
    """将编译错误和测试失败分为前端/后端两类

    Returns:
        (frontend_issues, backend_issues)
    """
    fe_issues = []
    be_issues = []

    build_errors = validation.get("build", {}).get("errors", []) if validation else []
    for err in build_errors:
        err_str = str(err).lower()
        if "not found" in err_str:
            continue
        if any(kw in err_str for kw in ["vue", ".ts", ".tsx", "vite", "webpack", "npm", "node_modules"]):
            fe_issues.append(f"【前端编译错误】\n{str(err)[:1500]}")
        elif any(kw in err_str for kw in ["java", ".xml", "maven", "pom", "spring"]):
            be_issues.append(f"【后端编译错误】\n{str(err)[:1500]}")
        else:
            fe_issues.append(f"【编译错误】\n{str(err)[:1500]}")
            be_issues.append(f"【编译错误】\n{str(err)[:1500]}")

    api_test = extract_json_from_text(tests.get("api_test", "")) if tests else None
    ui_test = extract_json_from_text(tests.get("ui_test", "")) if tests else None
    review = extract_json_from_text(tests.get("review", "")) if tests else None

    api_verdict = api_test.get("verdict", "PASS") if api_test else "PASS"
    ui_verdict = ui_test.get("verdict", "PASS") if ui_test else "PASS"
    review_verdict = review.get("verdict", "PASS") if review else "PASS"

    if api_verdict == "FAIL":
        be_issues.append(f"【API 测试失败】\n{json.dumps(api_test, ensure_ascii=False, indent=2)[:1000]}")
    if ui_verdict == "FAIL":
        fe_issues.append(f"【UI 测试失败】\n{json.dumps(ui_test, ensure_ascii=False, indent=2)[:1000]}")
    if review_verdict == "FAIL":
        issues_text = json.dumps(review.get("issues", []), ensure_ascii=False, indent=2)[:1000]
        fe_issues.append(f"【代码审查问题】\n{issues_text}")
        be_issues.append(f"【代码审查问题】\n{issues_text}")

    return fe_issues, be_issues


def _build_fix_prompt(issues: list, project_dir: str, direction: str) -> str:
    """构建修复 prompt（V5：精简错误 + 引导 Agent 自主 read）"""
    concise = []
    for issue in issues:
        lines = issue.splitlines()
        error_lines = [l for l in lines if any(kw in l.lower()
                       for kw in ["error", "failed", "exception", "cannot", "错误", "失败"])]
        if error_lines:
            concise.append("\n".join(error_lines[:30]))
        else:
            concise.append("\n".join(lines[:10]))

    issues_text = "\n\n".join(concise)

    if direction == "frontend":
        return f"""前端构建失败或测试不通过，请修复。

项目目录：{project_dir}

错误信息（精简版，完整错误请自己 run_command 查看）：
{issues_text}

工作流程：
1. 用 run_command("npm run build 2>&1", cwd="{project_dir}") 查看完整错误
2. 用 list_directory 查看项目文件结构
3. 用 read_file 读取出错的 .vue/.ts 文件
4. 用 write_file 修复代码
5. 用 run_command("npm run build", cwd="{project_dir}") 验证修复
6. 如果还有错误，重复上述步骤"""
    else:
        return f"""后端编译失败或测试不通过，请修复。

项目目录：{project_dir}

错误信息（精简版，完整错误请自己 run_command 查看）：
{issues_text}

工作流程：
1. 用 run_command("mvn compile 2>&1", cwd="{project_dir}") 查看完整错误
2. 用 list_directory 查看项目文件结构
3. 用 read_file 读取出错的 .java 文件
4. 用 write_file 修复代码
5. 用 run_command("mvn compile", cwd="{project_dir}") 验证修复
6. 如果还有错误，重复上述步骤"""


def _all_pass(validation: dict, tests: dict) -> bool:
    """检查编译 + 测试 + 审查是否全部通过"""
    if not validation or not validation.get("build", {}).get("success"):
        return False

    for key in ("api_test", "ui_test", "review"):
        text = tests.get(key, "") if tests else ""
        result = extract_json_from_text(text)
        if result and result.get("verdict") == "FAIL":
            return False

    return True
