"""
DevEngine 工具函数 — Agent 可调用的文件操作和命令执行工具
"""

import os
import re
import subprocess
from pathlib import Path
from typing import Optional


def write_file(path: str, content: str) -> str:
    """将内容写入指定文件路径，自动创建目录

    Args:
        path: 文件路径（相对或绝对）
        content: 文件内容

    Returns:
        写入结果信息
    """
    try:
        file_path = Path(path)
        file_path.parent.mkdir(parents=True, exist_ok=True)
        file_path.write_text(content, encoding="utf-8")
        return f"✅ 写入成功: {path} ({len(content)} 字节)"
    except Exception as e:
        return f"❌ 写入失败: {path} - {e}"


def read_file(path: str) -> str:
    """读取文件内容

    Args:
        path: 文件路径

    Returns:
        文件内容，失败时返回错误信息
    """
    try:
        file_path = Path(path)
        if not file_path.exists():
            return f"❌ 文件不存在: {path}"
        return file_path.read_text(encoding="utf-8")
    except Exception as e:
        return f"❌ 读取失败: {path} - {e}"


def list_files(directory: str, pattern: str = "**/*") -> list[str]:
    """列出目录下匹配的文件

    Args:
        directory: 目录路径
        pattern: glob 模式（默认 **/* 匹配所有文件）

    Returns:
        匹配的文件路径列表
    """
    try:
        dir_path = Path(directory)
        if not dir_path.exists():
            return [f"❌ 目录不存在: {directory}"]
        files = [str(f.relative_to(dir_path)) for f in dir_path.glob(pattern) if f.is_file()]
        return sorted(files) if files else ["(空目录)"]
    except Exception as e:
        return [f"❌ 列出文件失败: {directory} - {e}"]


def run_command(cmd: str, cwd: Optional[str] = None, timeout: int = 30) -> dict:
    """执行 shell 命令

    Args:
        cmd: 要执行的命令
        cwd: 工作目录（可选）
        timeout: 超时时间（秒，默认 30）

    Returns:
        {"stdout": str, "stderr": str, "returncode": int}
    """
    try:
        result = subprocess.run(
            cmd,
            shell=True,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
        )
        return {
            "stdout": result.stdout,
            "stderr": result.stderr,
            "returncode": result.returncode,
        }
    except subprocess.TimeoutExpired:
        return {
            "stdout": "",
            "stderr": f"命令超时 ({timeout}s): {cmd}",
            "returncode": -1,
        }
    except Exception as e:
        return {
            "stdout": "",
            "stderr": f"命令执行失败: {e}",
            "returncode": -1,
        }


def parse_code_blocks(text: str) -> list[dict]:
    """从 Agent 输出的 markdown 中提取代码块

    支持多种格式：
    - ```java // path/file.java
    - ```java:path/file.java
    - ```java filename=file.java
    - ```java // file.java (注释)

    修复内嵌 ``` 导致截断的问题。

    Args:
        text: Agent 输出的 markdown 文本

    Returns:
        [{"language": "java", "filename": "UserController.java", "content": "..."}]
    """
    results = []

    # 依次尝试多种格式
    patterns = [
        # ```java // path/file.java (可能带括号注释)
        (r'```(\w+)\s*//\s*([^\n(]+)', True),
        # ```java:path/file.java
        (r'```(\w+)\s*:\s*([^\n]+)', True),
        # ```java filename=file.java
        (r'```(\w+)\s+filename=(\S+)', True),
    ]

    used_positions = set()  # 记录已处理的位置，避免重复

    for pattern, has_filename in patterns:
        for match in re.finditer(pattern, text):
            start_pos = match.start()
            # 跳过已处理的位置
            if any(start_pos >= s and start_pos < e for s, e in used_positions):
                continue

            lang = match.group(1).lower()
            filename = match.group(2).strip() if has_filename else None

            # 找到代码内容的起始位置（换行符之后）
            line_end = text.find('\n', match.end())
            if line_end == -1:
                continue
            content_start = line_end + 1

            # 向后找闭合标记（同语言的 ```）
            close_pattern = f"```\\s*${lang}\\s*"
            # 简单找最近的 ```
            close_pos = text.find('```', content_start)
            if close_pos == -1:
                continue

            content = text[content_start:close_pos].strip()
            used_positions.add((start_pos, close_pos + 3))

            if not filename:
                filename = _infer_filename(lang)

            results.append({
                "language": lang,
                "filename": filename,
                "content": content,
            })

    # 按在原文中出现的位置排序
    results.sort(key=lambda x: text.find(f"```{x['language']}"))

    return results


def _infer_filename(language: str) -> str:
    """根据语言推断默认文件名"""
    defaults = {
        "java": "Main.java",
        "python": "main.py",
        "javascript": "main.js",
        "typescript": "main.ts",
        "vue": "App.vue",
        "html": "index.html",
        "css": "style.css",
        "yaml": "config.yml",
        "yml": "config.yml",
        "json": "config.json",
        "sql": "schema.sql",
        "bash": "script.sh",
        "shell": "script.sh",
    }
    return defaults.get(language, f"output.{language}")


def extract_json_from_text(text: str) -> Optional[dict]:
    """从文本中提取 JSON 对象

    Args:
        text: 可能包含 JSON 的文本

    Returns:
        解析后的 dict，失败返回 None
    """
    import json
    try:
        # 尝试找到第一个 { 到最后一个 }
        start = text.find("{")
        end = text.rfind("}") + 1
        if start != -1 and end > start:
            return json.loads(text[start:end])
    except (json.JSONDecodeError, ValueError):
        pass
    return None


def list_directory(path: str, pattern: str = "*.java") -> str:
    """列出目录下匹配的文件，返回文件列表字符串。

    Args:
        path: 目录路径
        pattern: glob 模式，如 '*.java' 或 '**/*.vue'

    Returns:
        文件列表，每行一个文件路径
    """
    try:
        dir_path = Path(path)
        if not dir_path.exists():
            return f"❌ 目录不存在: {path}"
        files = [str(f.relative_to(dir_path)) for f in dir_path.glob(pattern) if f.is_file()]
        if not files:
            return f"(没有匹配 {pattern} 的文件)"
        return "\n".join(sorted(files))
    except Exception as e:
        return f"❌ 列出目录失败: {path} - {e}"


def file_exists(path: str) -> str:
    """检查文件是否存在。

    Args:
        path: 文件路径

    Returns:
        "存在" 或 "不存在"
    """
    try:
        file_path = Path(path)
        if file_path.exists():
            size = file_path.stat().st_size
            return f"存在 ({size} 字节)"
        return "不存在"
    except Exception as e:
        return f"检查失败: {e}"


def append_file(path: str, content: str) -> str:
    """向文件追加内容（不覆盖）。

    Args:
        path: 文件路径
        content: 要追加的内容

    Returns:
        操作结果
    """
    try:
        file_path = Path(path)
        file_path.parent.mkdir(parents=True, exist_ok=True)
        with open(file_path, "a", encoding="utf-8") as f:
            f.write(content)
        return f"✅ 追加成功: {path} ({len(content)} 字节)"
    except Exception as e:
        return f"❌ 追加失败: {path} - {e}"


def search_in_file(path: str, keyword: str) -> str:
    """在文件中搜索关键词，返回匹配行。

    Args:
        path: 文件路径
        keyword: 搜索关键词

    Returns:
        匹配的行内容（最多返回 50 行）
    """
    try:
        file_path = Path(path)
        if not file_path.exists():
            return f"❌ 文件不存在: {path}"
        content = file_path.read_text(encoding="utf-8")
        lines = content.splitlines()
        matches = []
        for i, line in enumerate(lines, 1):
            if keyword.lower() in line.lower():
                matches.append(f"{i}: {line.strip()}")
                if len(matches) >= 50:
                    break
        if not matches:
            return f"未找到 '{keyword}'"
        return "\n".join(matches)
    except Exception as e:
        return f"搜索失败: {path} - {e}"


# 导出供其他模块使用
__all__ = [
    "write_file",
    "read_file",
    "list_files",
    "list_directory",
    "file_exists",
    "append_file",
    "search_in_file",
    "run_command",
    "parse_code_blocks",
    "extract_json_from_text",
]
