"""Configuration, paths, .env persistence, and model catalog."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from dotenv import dotenv_values

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
RENDERS_DIR = DATA_DIR / "renders"
TTS_CACHE_DIR = DATA_DIR / "tts_cache"
STATIC_DIR = BASE_DIR / "static"
ENV_PATH = BASE_DIR / ".env"
DB_PATH = DATA_DIR / "suchinam.db"

DEFAULT_CHANNEL_URL = "https://www.youtube.com/@%EC%88%98%EC%B9%98%EB%82%A8-l3z"
DEFAULT_CHANNEL_HANDLE = "@수치남-l3z"
DEFAULT_CHANNEL_ID = "UChebnr50i6eFbWaYViJBVJg"

DEFAULT_MODEL = "gemini-3.8-flash"
FALLBACK_MODEL = "gemini-3.5-flash-lite"
TTS_MODEL = "gemini-3.8-flash-tts"
DEFAULT_TTS_VOICE = "supertonic:F1"
SUPERTONIC_DEFAULT_VOICE = "F1"
TTSMAKER_DEFAULT_VOICE_ID = 5801
EMBEDDING_MODEL = "gemini-embedding-2"

MODEL_CATALOG: list[dict[str, Any]] = [
    {
        "id": "gemini-3.8-flash",
        "label": "Gemini 3.8 Flash",
        "badge": "추천 · 무료 티어",
        "free_tier": True,
        "description": "빠르고 똑똑한 균형형 모델 (무료 티어 지원)",
    },
    {
        "id": "gemini-3.5-flash-lite",
        "label": "Gemini 3.5 Flash-Lite",
        "badge": "초고속/절약 · 무료 티어",
        "free_tier": True,
        "description": "가장 가볍고 빠른 무료 티어 절약 모델",
    },
    {
        "id": "gemini-4-argon",
        "label": "Gemini 4 Argon",
        "badge": "고난도 추론 · 유료 티어",
        "free_tier": False,
        "description": "고난도 수학·논술 심층 추론 (결제 계정 필요)",
    },
    {
        "id": "gemini-4-carbon",
        "label": "Gemini 4 Carbon",
        "badge": "최고 성능 · 유료 티어",
        "free_tier": False,
        "description": "최상위 프론티어 수학·증명 모델 (결제 계정 필요)",
    },
]

TTS_VOICES: list[dict[str, Any]] = [
    # 1. Local Free Supertonic ONNX Voices (10 total: F1-F5, M1-M5)
    {"id": "supertonic:F1", "label": "F1 밝은 여성 · 수빈풍 (무료 로컬 기본)", "provider": "supertonic", "group": "로컬 무료 · 여성 (Supertonic 무제한)"},
    {"id": "supertonic:F2", "label": "F2 부드러운 여성 · 차분한 설명", "provider": "supertonic", "group": "로컬 무료 · 여성 (Supertonic 무제한)"},
    {"id": "supertonic:F3", "label": "F3 또렷한 여성 · 인강 강사 톤", "provider": "supertonic", "group": "로컬 무료 · 여성 (Supertonic 무제한)"},
    {"id": "supertonic:F4", "label": "F4 차분한 여성 · 안정적 중저음", "provider": "supertonic", "group": "로컬 무료 · 여성 (Supertonic 무제한)"},
    {"id": "supertonic:F5", "label": "F5 경쾌한 여성 · 활기찬 톤", "provider": "supertonic", "group": "로컬 무료 · 여성 (Supertonic 무제한)"},
    {"id": "supertonic:M1", "label": "M1 친근한 남성 · 명쾌한 설명", "provider": "supertonic", "group": "로컬 무료 · 남성 (Supertonic 무제한)"},
    {"id": "supertonic:M2", "label": "M2 차분한 남성 · 저음 안정형", "provider": "supertonic", "group": "로컬 무료 · 남성 (Supertonic 무제한)"},
    {"id": "supertonic:M3", "label": "M3 젊은 남성 · 에너지 있는 톤", "provider": "supertonic", "group": "로컬 무료 · 남성 (Supertonic 무제한)"},
    {"id": "supertonic:M4", "label": "M4 중후한 남성 · 다큐/논술 톤", "provider": "supertonic", "group": "로컬 무료 · 남성 (Supertonic 무제한)"},
    {"id": "supertonic:M5", "label": "M5 산뜻한 남성 · 또박또박 발음", "provider": "supertonic", "group": "로컬 무료 · 남성 (Supertonic 무제한)"},

    # 2. Gemini 3.8 Flash TTS Studio Voices (20 total: 12 Female, 8 Male)
    {"id": "Leda", "label": "Leda · 젊고 밝은 여성 톤", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Zephyr", "label": "Zephyr · 맑고 경쾌한 하이톤", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Kore", "label": "Kore · 또렷하고 단정한 여성", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Aoede", "label": "Aoede · 부드럽고 편한 중음", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Sulafat", "label": "Sulafat · 따뜻한 감성 여성", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Callirrhoe", "label": "Callirrhoe · 친근·여유로운 여성", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Vindemiatrix", "label": "Vindemiatrix · 온화한 선배/튜터 톤", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Despina", "label": "Despina · 매끄럽고 세련된 톤", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Laomedeia", "label": "Laomedeia · 생기 있고 리듬감 있는 톤", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Achernar", "label": "Achernar · 차분하고 부드러운 저음", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Autonoe", "label": "Autonoe · 밝고 긍정적인 해설", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},
    {"id": "Erinome", "label": "Erinome · 맑고 정갈한 낭독", "provider": "gemini", "group": "Gemini AI · 여성 (자연스러운 억양)"},

    {"id": "Puck", "label": "Puck · 경쾌·재치 있는 남성 톤", "provider": "gemini", "group": "Gemini AI · 남성 (자연스러운 억양)"},
    {"id": "Charon", "label": "Charon · 차분·신뢰감 있는 남성", "provider": "gemini", "group": "Gemini AI · 남성 (자연스러운 억양)"},
    {"id": "Fenrir", "label": "Fenrir · 힘 있고 열정적인 강의", "provider": "gemini", "group": "Gemini AI · 남성 (자연스러운 억양)"},
    {"id": "Orus", "label": "Orus · 진중하고 단단한 중저음", "provider": "gemini", "group": "Gemini AI · 남성 (자연스러운 억양)"},
    {"id": "Achird", "label": "Achird · 다정하고 친근한 형/오빠 톤", "provider": "gemini", "group": "Gemini AI · 남성 (자연스러운 억양)"},
    {"id": "Enceladus", "label": "Enceladus · 숨결 섞인 부드러운 톤", "provider": "gemini", "group": "Gemini AI · 남성 (자연스러운 억양)"},
    {"id": "Algenib", "label": "Algenib · 개성 있고 묵직한 보이스", "provider": "gemini", "group": "Gemini AI · 남성 (자연스러운 억양)"},
    {"id": "Sadaltager", "label": "Sadaltager · 지적인 다큐 해설 톤", "provider": "gemini", "group": "Gemini AI · 남성 (자연스러운 억양)"},

    # 3. Optional External Paid TTSMaker API
    {"id": "ttsmaker:5801", "label": "#5801 수빈 (유료 Pro 키 필요)", "provider": "ttsmaker", "voice_id": 5801, "group": "외부 유료 API (TTSMaker Pro 키 필요)"},
]

GEMINI_VOICE_IDS: set[str] = {v["id"] for v in TTS_VOICES if v.get("provider") == "gemini"}


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)


def load_settings() -> dict[str, str]:
    """Load current settings from .env merged with process env defaults."""
    ensure_dirs()
    file_vals: dict[str, str] = {}
    if ENV_PATH.exists():
        raw = dotenv_values(ENV_PATH, encoding="utf-8")
        file_vals = {k: (v or "") for k, v in raw.items() if k}

    return {
        "GEMINI_API_KEY": file_vals.get("GEMINI_API_KEY", os.environ.get("GEMINI_API_KEY", "")).strip(),
        "TTSMAKER_API_KEY": file_vals.get("TTSMAKER_API_KEY", os.environ.get("TTSMAKER_API_KEY", "")).strip(),
        "DEFAULT_TTS_VOICE": (
            file_vals.get("DEFAULT_TTS_VOICE") or os.environ.get("DEFAULT_TTS_VOICE") or DEFAULT_TTS_VOICE
        ).strip(),
        "DEFAULT_MODEL": (file_vals.get("DEFAULT_MODEL") or os.environ.get("DEFAULT_MODEL") or DEFAULT_MODEL).strip(),
        "FALLBACK_MODEL": (file_vals.get("FALLBACK_MODEL") or os.environ.get("FALLBACK_MODEL") or FALLBACK_MODEL).strip(),
        "TTS_MODEL": (file_vals.get("TTS_MODEL") or os.environ.get("TTS_MODEL") or TTS_MODEL).strip(),
        "EMBEDDING_MODEL": (file_vals.get("EMBEDDING_MODEL") or os.environ.get("EMBEDDING_MODEL") or EMBEDDING_MODEL).strip(),
        "HOST": (file_vals.get("HOST") or os.environ.get("HOST") or "0.0.0.0").strip(),
        "PORT": (file_vals.get("PORT") or os.environ.get("PORT") or "8765").strip(),
    }


def save_settings(updates: dict[str, str]) -> dict[str, str]:
    """Persist settings cleanly to .env (UTF-8) and update os.environ."""
    current = load_settings()
    for key, val in updates.items():
        if val is not None and key in current:
            current[key] = str(val).strip()

    lines = [
        "# Google AI Studio Gemini API & TTSMaker API Configuration",
        f"GEMINI_API_KEY={current['GEMINI_API_KEY']}",
        f"TTSMAKER_API_KEY={current['TTSMAKER_API_KEY']}",
        f"DEFAULT_TTS_VOICE={current['DEFAULT_TTS_VOICE']}",
        f"DEFAULT_MODEL={current['DEFAULT_MODEL']}",
        f"FALLBACK_MODEL={current['FALLBACK_MODEL']}",
        f"TTS_MODEL={current['TTS_MODEL']}",
        f"EMBEDDING_MODEL={current['EMBEDDING_MODEL']}",
        f"HOST={current['HOST']}",
        f"PORT={current['PORT']}",
        "",
    ]
    ENV_PATH.write_text("\n".join(lines), encoding="utf-8")
    for key, val in current.items():
        if val:
            os.environ[key] = val
    return current


def mask_api_key(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 10:
        return "*" * len(key)
    return f"{key[:6]}...{key[-4:]}"
