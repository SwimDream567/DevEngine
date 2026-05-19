"""
Pydantic 数据模型 — API 请求/响应
"""

from pydantic import BaseModel
from typing import Optional


class TaskCreateRequest(BaseModel):
    """提交新任务"""
    name: str
    description: str
    project_dir: Optional[str] = None
    priority: int = 0


class TaskResponse(BaseModel):
    """任务响应"""
    id: str
    name: str
    description: str
    status: str
    priority: int = 0
    project_dir: Optional[str] = None
    created_at: Optional[str] = None
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
    elapsed_seconds: Optional[float] = None
    error: Optional[str] = None
    result_summary: Optional[dict] = None


class CostSummaryResponse(BaseModel):
    """消耗汇总"""
    total_prompt_tokens: int = 0
    total_completion_tokens: int = 0
    total_tokens: int = 0
    total_calls: int = 0
    by_model: dict = {}
    task_count: int = 0
    updated_at: Optional[str] = None
