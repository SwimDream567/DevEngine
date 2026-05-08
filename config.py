"""
DevEngine 配置 — 多厂模型 API 定义
"""
import os
from pathlib import Path
from dotenv import load_dotenv
from dataclasses import dataclass, field

# 确保无论从哪个目录运行都能加载 .env
_env_path = Path(__file__).parent / ".env"
load_dotenv(_env_path)


# ============================================================
# 模型提供商定义
# ============================================================

@dataclass
class Provider:
    """一个模型提供商"""
    name: str           # 厂名
    base_url: str       # API 地址
    api_key: str        # 密钥
    models: dict = field(default_factory=dict)  # {角色: 模型名}


def _env(key: str, fallback: str = "") -> str:
    return os.getenv(key, fallback).strip()


PROVIDERS = {
    "glm": Provider(
        name="智谱 GLM",
        base_url=_env("GLM_BASE_URL", "https://open.bigmodel.cn/api/paas/v4"),
        api_key=_env("GLM_API_KEY"),
        models={
            "planner":  "glm-4-plus",
            "coder":    "glm-4-plus",
            "tester":   "glm-4-flash",
            "reviewer": "glm-4-plus",
        },
    ),
    "deepseek": Provider(
        name="DeepSeek",
        base_url=_env("DEEPSEEK_BASE_URL", "https://api.deepseek.com/v1"),
        api_key=_env("DEEPSEEK_API_KEY"),
        models={
            "planner":  "deepseek-chat",
            "coder":    "deepseek-chat",
            "tester":   "deepseek-chat",
            "reviewer": "deepseek-chat",
        },
    ),
    "mimo_max": Provider(
        name="MiMo Max",
        base_url=_env("MIMO_MAX_BASE_URL", "https://api.xiaomimimo.com/v1"),
        api_key=_env("MIMO_MAX_API_KEY"),
        models={
            "planner":  "mimo-v2.5-pro",
            "coder":    "mimo-v2.5",
            "tester":   "mimo-v2-omni",
            "reviewer": "mimo-v2.5-pro",
        },
    ),
    "mimo_std": Provider(
        name="MiMo Standard",
        base_url=_env("MIMO_STD_BASE_URL", "https://api.xiaomimimo.com/v1"),
        api_key=_env("MIMO_STD_API_KEY"),
        models={
            "planner":  "mimo-v2.5",
            "coder":    "mimo-v2.5",
            "tester":   "mimo-v2-omni",
            "reviewer": "mimo-v2.5",
        },
    ),
    "minimax": Provider(
        name="MiniMax",
        base_url=_env("MINIMAX_BASE_URL", "https://api.minimax.chat/v1"),
        api_key=_env("MINIMAX_API_KEY"),
        models={
            "planner":  "MiniMax-M1",
            "coder":    "MiniMax-M1",
            "tester":   "MiniMax-Text-01",
            "reviewer": "MiniMax-M1",
        },
    ),
}
