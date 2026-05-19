"""
项目上下文 — ProjectContext + 扫描/检测辅助函数

Phase 0 采集的项目感知数据，贯穿所有 Phase。
"""

import json
import logging
import os
import re
from dataclasses import dataclass
from pathlib import Path

from tools import run_command

logger = logging.getLogger("devengine")


@dataclass
class ProjectContext:
    """项目上下文 — 贯穿所有 Phase 的项目感知数据"""
    # 基础信息
    project_dir: str
    is_new_project: bool
    tech_stack: list[str]
    file_count: int
    git_status: str

    # 结构感知
    directory_tree: str
    existing_files: dict[str, int]          # {相对路径: 行数}

    # 代码感知
    key_files: dict[str, str]               # {文件名: 内容(截断)}
    existing_entities: list[str]
    existing_controllers: list[str]
    existing_services: list[str]
    existing_vue_components: list[str]

    # 风格感知
    response_format: str | None
    base_controller: str | None
    package_name: str | None

    # Git 历史
    recent_commits: list[str]


def _get_directory_tree(project_dir: str, max_depth: int = 3) -> str:
    """获取目录树（排除 node_modules/target/.git）"""
    project_path = Path(project_dir)
    if not project_path.exists():
        return "(目录不存在)"
    lines = []
    for root, dirs, files in os.walk(project_dir):
        dirs[:] = [d for d in dirs if d not in
                   ("node_modules", "target", ".git", "__pycache__", ".idea", ".vscode")]
        rel = os.path.relpath(root, project_dir)
        depth = rel.count(os.sep) if rel != "." else 0
        if depth > max_depth:
            dirs.clear()
            continue
        indent = "  " * depth
        dirname = os.path.basename(root) if rel != "." else "."
        lines.append(f"{indent}{dirname}/")
        for f in files[:20]:
            lines.append(f"{indent}  {f}")
        if len(files) > 20:
            lines.append(f"{indent}  ... ({len(files) - 20} 个文件省略)")
    return "\n".join(lines[:200])


def _read_key_files(project_dir: str, tech_stack: list[str]) -> dict[str, str]:
    """读取关键配置文件内容（每个最多 3000 字符）"""
    key_files = {}
    candidates = ["pom.xml", "package.json", "application.yml", "application.properties",
                  "vite.config.ts", "vite.config.js", "tsconfig.json"]
    project_path = Path(project_dir)
    for name in candidates:
        path = project_path / name
        if path.exists():
            try:
                content = path.read_text(encoding="utf-8", errors="replace")
                key_files[name] = content[:3000]
            except OSError as e:
                logger.debug("读取关键文件 %s 失败: %s", name, e)
    return key_files


def _scan_java_classes(project_dir: str, layer: str) -> list[str]:
    """扫描 Java 项目中已有的类名（entity/controller/service）"""
    project_path = Path(project_dir)
    classes = []
    for p in project_path.glob(f"src/main/java/**/{layer}/*.java"):
        classes.append(p.stem)
    if not classes:
        for p in project_path.glob(f"**/{layer}/*.java"):
            if "node_modules" not in str(p) and "target" not in str(p):
                classes.append(p.stem)
    return sorted(classes)


def _scan_vue_components(project_dir: str) -> list[str]:
    """扫描已有的 Vue 组件"""
    project_path = Path(project_dir)
    components = []
    for p in project_path.glob("src/**/*.vue"):
        if "node_modules" not in str(p):
            components.append(p.name)
    return sorted(components)


def _detect_response_format(project_dir: str) -> str | None:
    """检测统一响应格式类名（如 Result<T>、ApiResponse）"""
    project_path = Path(project_dir)
    for p in project_path.glob("src/main/java/**/*.java"):
        if "node_modules" in str(p) or "target" in str(p):
            continue
        try:
            content = p.read_text(encoding="utf-8", errors="replace")
            for pattern in [r'class\s+(Result|R<|ApiResponse|CommonResult|JsonResult|AjaxResult)\s*',
                            r'class\s+(\w+Result)\s*<', r'class\s+(\w+Response)\s*<']:
                m = re.search(pattern, content)
                if m:
                    return m.group(1).split("<")[0].strip()
        except (OSError, UnicodeDecodeError) as e:
            logger.debug("读取响应格式类 %s 失败: %s", p, e)
    return None


def _detect_package_name(project_dir: str) -> str | None:
    """检测 Java 包名（从已有 Java 文件提取 package 声明）"""
    project_path = Path(project_dir)
    for p in project_path.glob("src/main/java/**/*.java"):
        try:
            content = p.read_text(encoding="utf-8", errors="replace")
            for line in content.splitlines()[:5]:
                if line.startswith("package "):
                    return line.replace("package", "").replace(";", "").strip()
        except (OSError, UnicodeDecodeError) as e:
            logger.debug("读取包名 %s 失败: %s", p, e)
    return None


def _detect_base_class(project_dir: str, suffix: str) -> str | None:
    """检测是否有 Base{suffix} 基类"""
    project_path = Path(project_dir)
    name = f"Base{suffix}"
    for p in project_path.glob(f"src/main/java/**/{name}.java"):
        return name
    return None


def _detect_missing_skeleton(ctx: "ProjectContext") -> list[str]:
    """检测缺失的骨架文件"""
    expected = {
        "Spring Boot": ["pom.xml"],
        "Vue": ["package.json"],
    }
    missing = []
    project_path = Path(ctx.project_dir)
    for tech in ctx.tech_stack:
        for file in expected.get(tech, []):
            if not (project_path / file).exists():
                missing.append(file)
    has_application = any("Application" in f for f in ctx.existing_files)
    if "Spring Boot" in ctx.tech_stack and not has_application:
        missing.append("Application.java (启动类)")
    has_index_html = (project_path / "index.html").exists()
    if "Vue" in ctx.tech_stack and not has_index_html:
        missing.append("index.html")
    return missing


def _build_existing_code_summary(ctx: "ProjectContext") -> str:
    """构建已有代码摘要（传给 Agent 的上下文）"""
    parts = []
    parts.append(f"技术栈: {', '.join(ctx.tech_stack)}")
    parts.append(f"目录结构:\n{ctx.directory_tree}")

    if ctx.existing_entities:
        parts.append(f"已有 Entity: {', '.join(ctx.existing_entities)}")
    if ctx.existing_controllers:
        parts.append(f"已有 Controller: {', '.join(ctx.existing_controllers)}")
    if ctx.existing_services:
        parts.append(f"已有 Service: {', '.join(ctx.existing_services)}")
    if ctx.existing_vue_components:
        parts.append(f"已有 Vue 组件: {', '.join(ctx.existing_vue_components)}")
    if ctx.response_format:
        parts.append(f"统一响应格式: {ctx.response_format}")
    if ctx.package_name:
        parts.append(f"包名: {ctx.package_name}")

    if ctx.key_files:
        parts.append("关键配置文件:")
        for name, content in ctx.key_files.items():
            parts.append(f"  {name}:\n{content[:500]}")

    return "\n\n".join(parts)


def _get_recent_commits(project_dir: str, count: int = 5) -> list[str]:
    """获取最近的 git commit"""
    result = run_command(f"git log --oneline -{count}", cwd=project_dir, timeout=5)
    if result["returncode"] == 0 and result["stdout"].strip():
        return result["stdout"].strip().splitlines()
    return []


def _count_file_changes(project_dir: str) -> dict:
    """统计文件变更（基于 git diff）"""
    r1 = run_command("git diff --name-only HEAD", cwd=project_dir, timeout=5)
    modified = r1["stdout"].strip().splitlines() if r1["returncode"] == 0 and r1["stdout"].strip() else []
    r2 = run_command("git ls-files --others --exclude-standard", cwd=project_dir, timeout=5)
    new_files = r2["stdout"].strip().splitlines() if r2["returncode"] == 0 and r2["stdout"].strip() else []
    return {"modified": modified, "new": new_files}


def _scan_existing_files(project_dir: str) -> dict[str, int]:
    """扫描已有代码文件及行数"""
    project_path = Path(project_dir)
    result = {}
    patterns = ["**/*.java", "**/*.vue", "**/*.ts", "**/*.xml", "**/*.yml", "**/*.json"]
    for pattern in patterns:
        for p in project_path.glob(pattern):
            if "node_modules" in str(p) or "target" in str(p):
                continue
            rel = str(p.relative_to(project_path))
            try:
                lines = len(p.read_text(encoding="utf-8", errors="replace").splitlines())
                result[rel] = lines
            except (OSError, UnicodeDecodeError) as e:
                logger.debug("统计行数 %s 失败: %s", rel, e)
                result[rel] = 0
    return result


def _detect_tech_stack(project_dir: str) -> tuple[str, list[str]]:
    """检测项目技术栈（V2 增强版）

    Returns:
        (tech_stack_str, technologies_list)
    """
    project_path = Path(project_dir)
    technologies = []

    if (project_path / "pom.xml").exists() or (project_path / "build.gradle").exists():
        technologies.append("Spring Boot")

    if (project_path / "package.json").exists():
        try:
            pkg = json.loads((project_path / "package.json").read_text(encoding="utf-8"))
            deps = {**pkg.get("dependencies", {}), **pkg.get("devDependencies", {})}
            if "vue" in deps:
                technologies.append("Vue")
            if "react" in deps:
                technologies.append("React")
            if "angular" in deps:
                technologies.append("Angular")
            if "typescript" in deps or "ts-node" in deps:
                technologies.append("TypeScript")
        except (json.JSONDecodeError, OSError) as e:
            logger.debug("读取 package.json 检测技术栈失败: %s", e)

    if (project_path / "requirements.txt").exists() or (project_path / "pyproject.toml").exists():
        technologies.append("Python")

    if (project_path / "go.mod").exists():
        technologies.append("Go")

    if not technologies:
        if list(project_path.glob("*.java")):
            technologies.append("Java")
        if list(project_path.glob("*.py")):
            technologies.append("Python")

    tech_str = " + ".join(technologies) if technologies else "new (空项目)"
    return tech_str, technologies
