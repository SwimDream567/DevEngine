"""
DevEngine 代码落地引擎 — 将 Agent 输出写入项目目录
"""

import json
from datetime import datetime
from pathlib import Path
from typing import Optional

from tools import write_file, parse_code_blocks


class CodeWriter:
    """将 Agent 输出的代码写入项目目录"""

    def __init__(self, project_dir: str):
        """初始化代码写入器

        Args:
            project_dir: 目标项目根目录，如 D:/code/TaskManager
        """
        self.project_dir = Path(project_dir)
        self.project_dir.mkdir(parents=True, exist_ok=True)
        self.written_files: list[str] = []

    def write_agent_output(self, agent_name: str, output: str) -> list[str]:
        """解析 Agent 输出中的代码块，写入项目目录

        Args:
            agent_name: Agent 名称（用于日志）
            output: Agent 输出的 markdown 文本

        Returns:
            写入的文件路径列表
        """
        code_blocks = parse_code_blocks(output)
        written = []

        for block in code_blocks:
            filename = block["filename"]
            content = block["content"]
            language = block["language"]

            # 根据语言决定文件路径
            file_path = self._resolve_file_path(filename, language)

            # 冲突检测：避免大文件被小内容覆盖
            if file_path.exists():
                existing_size = file_path.stat().st_size
                new_size = len(content.encode('utf-8'))
                # 已有大文件（>100B）被小内容（<50B）覆盖时跳过
                if existing_size > 100 and new_size < 50:
                    print(f"  ⚠️ [{agent_name}] 跳过覆盖: {file_path.name} (已有 {existing_size}B > 新 {new_size}B)")
                    continue

            # 写入文件
            result = write_file(str(file_path), content)
            print(f"  📝 [{agent_name}] {result}")

            if "✅" in result:
                written.append(str(file_path))
                self.written_files.append(str(file_path))

        return written

    def _resolve_file_path(self, filename: str, language: str) -> Path:
        """根据文件名和语言解析完整文件路径

        规则：
        - 如果 filename 包含路径分隔符，直接使用
        - 如果是 Java 文件，放到 src/main/java/com/example/ 下
        - 如果是 Vue/TS 文件，放到 src/ 下
        - 其他文件放到根目录
        """
        file_path = Path(filename)

        # 如果已经是完整路径，直接返回
        if len(file_path.parts) > 1:
            return self.project_dir / file_path

        # 根据语言决定目录
        if language == "java":
            # Java 文件放到包结构下
            package_dir = "src/main/java/com/example"
            return self.project_dir / package_dir / filename
        elif language in ("vue", "typescript", "ts"):
            # Vue/TS 文件放到 src 下
            return self.project_dir / "src" / filename
        elif language in ("yaml", "yml"):
            # 配置文件放到 src/main/resources 或根目录
            if "application" in filename.lower():
                return self.project_dir / "src/main/resources" / filename
            return self.project_dir / filename
        else:
            # 其他文件放到根目录
            return self.project_dir / filename

    def write_contract(self, contract: dict) -> str:
        """将 API 契约写入 docs/api-contract.md

        Args:
            contract: API 契约字典

        Returns:
            写入的文件路径
        """
        # 确保 docs 目录存在
        docs_dir = self.project_dir / "docs"
        docs_dir.mkdir(parents=True, exist_ok=True)

        # 格式化为 Markdown
        md_content = self._format_contract_md(contract)

        file_path = docs_dir / "api-contract.md"
        write_file(str(file_path), md_content)
        print(f"  📝 [Planner] ✅ 写入 API 契约: {file_path}")
        self.written_files.append(str(file_path))
        return str(file_path)

    def _format_contract_md(self, contract: dict) -> str:
        """将 API 契约格式化为 Markdown"""
        lines = ["# API 契约\n"]
        lines.append(f"生成时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n")

        # 端点列表
        endpoints = contract.get("endpoints", [])
        if endpoints:
            lines.append("## 接口列表\n")
            lines.append("| 方法 | 路径 | 说明 |")
            lines.append("|------|------|------|")
            for ep in endpoints:
                method = ep.get("method", "GET")
                path = ep.get("path", "/")
                desc = ep.get("description", "")
                lines.append(f"| {method} | `{path}` | {desc} |")
            lines.append("")

        # 数据模型
        models = contract.get("models", [])
        if models:
            lines.append("## 数据模型\n")
            for model in models:
                name = model.get("name", "Unknown")
                fields = model.get("fields", [])
                lines.append(f"### {name}\n")
                if fields:
                    lines.append("| 字段 | 类型 | 说明 |")
                    lines.append("|------|------|------|")
                    for field in fields:
                        if isinstance(field, dict):
                            fname = field.get("name", "")
                            ftype = field.get("type", "")
                            fdesc = field.get("description", "")
                            lines.append(f"| {fname} | {ftype} | {fdesc} |")
                        elif isinstance(field, str):
                            ftype = fields[field] if isinstance(fields, dict) else ""
                            lines.append(f"| {field} | {ftype} | |")
                lines.append("")

        # 备注
        notes = contract.get("notes", "")
        if notes:
            lines.append("## 备注\n")
            lines.append(notes)
            lines.append("")

        # 原始 JSON（用于调试）
        lines.append("## 原始 JSON\n")
        lines.append("```json")
        lines.append(json.dumps(contract, ensure_ascii=False, indent=2))
        lines.append("```")

        return "\n".join(lines)

    def write_plan(self, plan: dict) -> str:
        """将开发计划写入 docs/plans/plan.md

        Args:
            plan: 开发计划字典

        Returns:
            写入的文件路径
        """
        # 确保目录存在
        plans_dir = self.project_dir / "docs" / "plans"
        plans_dir.mkdir(parents=True, exist_ok=True)

        # 格式化为 Markdown
        md_content = self._format_plan_md(plan)

        file_path = plans_dir / "plan.md"
        write_file(str(file_path), md_content)
        print(f"  📝 [Planner] ✅ 写入开发计划: {file_path}")
        self.written_files.append(str(file_path))
        return str(file_path)

    def _format_plan_md(self, plan: dict) -> str:
        """将开发计划格式化为 Markdown"""
        lines = ["# 开发计划\n"]
        lines.append(f"生成时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n")

        # 任务列表
        tasks = plan.get("tasks", [])
        if tasks:
            lines.append("## 任务清单\n")
            lines.append("| ID | 标题 | 并行 | 依赖 |")
            lines.append("|----|------|------|------|")
            for task in tasks:
                tid = task.get("id", "")
                title = task.get("title", "")
                parallel = "✅" if task.get("parallel", False) else "❌"
                depends = ", ".join(task.get("depends_on", [])) or "-"
                lines.append(f"| {tid} | {title} | {parallel} | {depends} |")
            lines.append("")

        # 原始 JSON
        lines.append("## 原始 JSON\n")
        lines.append("```json")
        lines.append(json.dumps(plan, ensure_ascii=False, indent=2))
        lines.append("```")

        return "\n".join(lines)

    def write_report(self, phase: str, content: str) -> str:
        """将测试/审查报告写入 docs/reports/

        Args:
            phase: 阶段名称（如 api_test, ui_test, review）
            content: 报告内容

        Returns:
            写入的文件路径
        """
        # 确保目录存在
        reports_dir = self.project_dir / "docs" / "reports"
        reports_dir.mkdir(parents=True, exist_ok=True)

        # 生成文件名
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        filename = f"{phase}-{timestamp}.md"
        file_path = reports_dir / filename

        write_file(str(file_path), content)
        print(f"  📝 [{phase}] ✅ 写入报告: {file_path}")
        self.written_files.append(str(file_path))
        return str(file_path)

    def get_written_files(self) -> list[str]:
        """获取所有已写入的文件列表"""
        return self.written_files.copy()

    def clear_written_files(self) -> None:
        """清空已写入文件列表"""
        self.written_files.clear()


# 便捷函数
def create_writer(project_dir: str) -> CodeWriter:
    """创建 CodeWriter 实例"""
    return CodeWriter(project_dir)
