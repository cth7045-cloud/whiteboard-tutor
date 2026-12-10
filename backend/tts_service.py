"""TTS service supporting Supertonic local Korean ONNX TTS (default) and optional TTSMaker API v2."""
from __future__ import annotations

import base64
import hashlib
import importlib.util
import io
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from backend import math_speech
from backend.config import (
    SUPERTONIC_DEFAULT_VOICE,
    TTS_CACHE_DIR,
    TTSMAKER_DEFAULT_VOICE_ID,
    ensure_dirs,
    load_settings,
)

SUPERTONIC_VOICES: tuple[str, ...] = ("F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5")
_SUPERTONIC_LOCK = threading.Lock()
_SUPERTONIC_ENGINE: Any = None
_SUPERTONIC_STYLES: dict[str, Any] = {}

TTSMAKER_API_BASE = "https://api.ttsmaker.com/v2"
USER_AGENT = "SuchinamMathTutor/1.0"


def is_supertonic_available() -> bool:
    return importlib.util.find_spec("supertonic") is not None


def parse_supertonic_voice(voice: str | None) -> str | None:
    """Return canonical Supertonic voice name ('F1'..'M5') if voice targets Supertonic."""
    raw = (voice or "").strip()
    if not raw:
        return None
    if raw.lower().startswith("supertonic:"):
        raw = raw.split(":", 1)[1].strip()
    cand = raw.upper()
    return cand if cand in SUPERTONIC_VOICES else None


def _get_supertonic_engine_and_style(voice_name: str) -> tuple[Any, Any]:
    global _SUPERTONIC_ENGINE
    if _SUPERTONIC_ENGINE is None:
        from supertonic import TTS

        _SUPERTONIC_ENGINE = TTS(auto_download=True)
    if voice_name not in _SUPERTONIC_STYLES:
        _SUPERTONIC_STYLES[voice_name] = _SUPERTONIC_ENGINE.get_voice_style(voice_name=voice_name)
    return _SUPERTONIC_ENGINE, _SUPERTONIC_STYLES[voice_name]


def warmup_supertonic() -> None:
    """Pre-load the default Supertonic ONNX model in the background at server startup."""
    try:
        with _SUPERTONIC_LOCK:
            _get_supertonic_engine_and_style(SUPERTONIC_DEFAULT_VOICE)
    except Exception:
        pass


def generate_supertonic_tts(
    text: str,
    voice_name: str = SUPERTONIC_DEFAULT_VOICE,
    speed: float = 1.0,
) -> dict[str, Any]:
    """Generate Korean narration MP3 (or WAV fallback) via local Supertonic ONNX engine with disk cache."""
    import os

    ensure_dirs()
    clean_text = math_speech.math_to_korean_speech(text) or _clean_tts_text(text)
    if not clean_text:
        raise ValueError("음성으로 변환할 대사가 비어 있습니다.")

    vname = parse_supertonic_voice(voice_name) or SUPERTONIC_DEFAULT_VOICE
    # Keep synthesized cadence fixed so HTML Audio.playbackRate handles speed cleanly without double-scaling
    synth_speed = 1.03
    cache_key = hashlib.sha256(f"v3:{vname}:{synth_speed}:{clean_text}".encode("utf-8")).hexdigest()[:24]
    mp3_path = TTS_CACHE_DIR / f"supertonic_{vname}_{cache_key}.mp3"
    wav_path = TTS_CACHE_DIR / f"supertonic_{vname}_{cache_key}.wav"

    if mp3_path.exists() and mp3_path.stat().st_size > 128:
        audio_bytes = mp3_path.read_bytes()
        return {
            "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
            "mime_type": "audio/mpeg",
            "provider": "supertonic",
            "model": "supertonic-onnx",
            "voice": f"supertonic:{vname}",
            "voice_name": vname,
            "cached": True,
        }
    if wav_path.exists() and wav_path.stat().st_size > 44:
        audio_bytes = wav_path.read_bytes()
        return {
            "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
            "mime_type": "audio/wav",
            "provider": "supertonic",
            "model": "supertonic-onnx",
            "voice": f"supertonic:{vname}",
            "voice_name": vname,
            "cached": True,
        }

    with _SUPERTONIC_LOCK:
        if mp3_path.exists() and mp3_path.stat().st_size > 128:
            audio_bytes = mp3_path.read_bytes()
            return {
                "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
                "mime_type": "audio/mpeg",
                "provider": "supertonic",
                "model": "supertonic-onnx",
                "voice": f"supertonic:{vname}",
                "voice_name": vname,
                "cached": True,
            }

        tts, style = _get_supertonic_engine_and_style(vname)
        try:
            is_valid, unsupported = tts.model.text_processor.validate_text(clean_text)
            if not is_valid and unsupported:
                bad_set = set(unsupported)
                clean_text = "".join(" " if ch in bad_set else ch for ch in clean_text)
                clean_text = re.sub(r"\s+", " ", clean_text).strip() or "음성 설명을 확인해 주세요."
        except Exception:
            pass
        wav, _dur = tts.synthesize(
            text=clean_text,
            voice_style=style,
            lang="ko",
            total_steps=5,
            speed=synth_speed,
        )

        mime_type = "audio/wav"
        cache_path = wav_path
        audio_bytes: bytes | None = None
        try:
            import soundfile as sf

            mp3_buf = io.BytesIO()
            sf.write(mp3_buf, wav.squeeze(), tts.sample_rate, format="MP3")
            encoded = mp3_buf.getvalue()
            if len(encoded) > 128:
                audio_bytes = encoded
                mime_type = "audio/mpeg"
                cache_path = mp3_path
        except Exception:
            audio_bytes = None

        if audio_bytes is not None:
            tmp_path = TTS_CACHE_DIR / f".tmp_{cache_path.name}"
            tmp_path.write_bytes(audio_bytes)
            os.replace(tmp_path, cache_path)
        else:
            tmp_path = TTS_CACHE_DIR / f".tmp_{wav_path.name}"
            tts.save_audio(wav, str(tmp_path))
            os.replace(tmp_path, wav_path)
            audio_bytes = wav_path.read_bytes()

    return {
        "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
        "mime_type": mime_type,
        "provider": "supertonic",
        "model": "supertonic-onnx",
        "voice": f"supertonic:{vname}",
        "voice_name": vname,
        "cached": False,
    }


def generate_supertonic_sample(voice_name: str = SUPERTONIC_DEFAULT_VOICE) -> tuple[bytes, str]:
    """Generate and cache a brief Korean lecturer sample audio for the selected Supertonic voice."""
    vname = parse_supertonic_voice(voice_name)
    if not vname:
        raise ValueError(f"지원되지 않는 Supertonic 음성입니다: {voice_name}")

    sample_text = "안녕하세요! 수치남 AI 강사입니다. 포물선 $y = x^2$ 와 직선 $y = 2x + 3$ 의 교점도 쉽게 설명해 드릴게요."
    res = generate_supertonic_tts(sample_text, voice_name=vname, speed=1.0)
    return base64.b64decode(res["audio_base64"]), res.get("mime_type") or "audio/mpeg"

# Allowlist of official Korean voice preview URLs returned by v2/get-voice-list
TTSMAKER_SAMPLE_URLS: dict[int, str] = {
    5801: "https://s7.ttsmaker-vip-file.com/samples/pro_5801.mp3",
    5802: "https://s7.ttsmaker-vip-file.com/samples/pro_5802.mp3",
    5888: "https://s2.ttsmaker-vip-file.com/samples/pro_5888.mp3",
    268: "https://s6.ttsmaker-vip-file.com/samples/pro_268.mp3",
    503: "https://s2.ttsmaker-vip-file.com/samples/pro_503.mp3",
    507: "https://s13.ttsmaker-vip-file.com/samples/pro_507.mp3",
}

_RATE_LOCK = threading.Lock()
_LAST_CALL_TS = 0.0
_MIN_INTERVAL_SEC = 1.15


def parse_ttsmaker_voice_id(voice: str | None) -> int | None:
    """Return numeric TTSMaker voice_id if voice specifies TTSMaker, else None."""
    raw = (voice or "").strip()
    if not raw:
        return None
    if raw.startswith("ttsmaker:"):
        raw = raw.split(":", 1)[1].strip()
    if raw.isdigit():
        return int(raw)
    return None


def _clean_tts_text(text: str) -> str:
    cleaned = re.sub(r"[*_`#]+", " ", text or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:19000]


def _respect_qps_limit() -> None:
    """Serialize live TTSMaker API calls to respect the official 1 QPS limit."""
    global _LAST_CALL_TS
    now = time.monotonic()
    wait_sec = _MIN_INTERVAL_SEC - (now - _LAST_CALL_TS)
    if wait_sec > 0:
        time.sleep(wait_sec)
    _LAST_CALL_TS = time.monotonic()


def _download_bytes(url: str, timeout: int = 25) -> bytes:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https":
        raise ValueError("보안상 HTTPS 오디오 URL만 다운로드할 수 있습니다.")
    req = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "audio/mpeg, audio/*, */*"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        ctype = (resp.headers.get("Content-Type") or "").lower()
        data = resp.read()
        if ctype.startswith("text/html") or not data:
            raise RuntimeError("TTSMaker 오디오 파일 대신 비정상 응답이 반환되었습니다.")
        return data


def _http_json(url: str, payload: dict[str, Any] | None = None, timeout: int = 25) -> dict[str, Any]:
    headers = {"Accept": "application/json", "User-Agent": USER_AGENT}
    body: bytes | None = None
    method = "GET"
    if payload is not None:
        method = "POST"
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")[:400]
        if exc.code == 429:
            raise RuntimeError("TTSMaker 요청 속도 제한(초당 1회)에 도달했습니다. 잠시 후 다시 시도해 주세요.") from exc
        raise RuntimeError(f"TTSMaker API 오류 (HTTP {exc.code}): {err_body}") from exc


def generate_ttsmaker_tts(
    text: str,
    voice_id: int = TTSMAKER_DEFAULT_VOICE_ID,
    speed: float = 1.0,
    api_key_override: str | None = None,
) -> dict[str, Any]:
    """Generate Korean speech MP3 via TTSMaker API v2 and cache by content hash."""
    ensure_dirs()
    clean_text = math_speech.math_to_korean_speech(text) or _clean_tts_text(text)
    if not clean_text:
        raise ValueError("음성으로 변환할 대사가 비어 있습니다.")

    vid = int(voice_id or TTSMAKER_DEFAULT_VOICE_ID)
    clamped_speed = 1.0
    cache_key = hashlib.sha256(f"v2:{vid}:{clamped_speed}:{clean_text}".encode("utf-8")).hexdigest()[:24]
    cache_path = TTS_CACHE_DIR / f"ttsmaker_{vid}_{cache_key}.mp3"

    if cache_path.exists() and cache_path.stat().st_size > 0:
        audio_bytes = cache_path.read_bytes()
        return {
            "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
            "mime_type": "audio/mpeg",
            "provider": "ttsmaker",
            "model": "ttsmaker-v2",
            "voice": f"ttsmaker:{vid}",
            "voice_id": vid,
            "cached": True,
        }

    settings = load_settings()
    api_key = (api_key_override or settings.get("TTSMAKER_API_KEY") or "").strip()
    if not api_key:
        raise ValueError(
            "TTSMaker API 키가 설정되지 않았습니다. 좌측 하단 [API 키 설정]에서 TTSMaker API 키를 입력해 주세요."
        )

    payload = {
        "api_key": api_key,
        "text": clean_text,
        "voice_id": vid,
        "audio_format": "mp3",
        "audio_speed": clamped_speed,
        "audio_volume": 1.0,
        "text_paragraph_pause_time": 0,
    }

    with _RATE_LOCK:
        _respect_qps_limit()
        res = _http_json(f"{TTSMAKER_API_BASE}/create-tts-order", payload=payload, timeout=30)

    if res.get("error_code") != 0:
        summary = res.get("error_summary") or ""
        msg = res.get("msg") or "TTSMaker 음성 생성 실패"
        if summary == "TEXT_MISMATCH_DEMO_API_KEY" or res.get("is_demo_token"):
            raise ValueError(
                "TTSMaker 데모 키(replace_this_demo_key)는 테스트용 고정 문구만 지원합니다. "
                "TTSMaker Pro/Studio 개인 API 키를 입력해 주세요."
            )
        raise ValueError(f"TTSMaker 오류 ({summary or res.get('error_code')}): {msg}")

    primary_url = (res.get("audio_download_url") or res.get("audio_file_url") or "").strip()
    backup_url = (res.get("audio_download_backup_url") or "").strip()
    if not primary_url and not backup_url:
        raise RuntimeError("TTSMaker 응답에 오디오 다운로드 URL이 포함되지 않았습니다.")

    try:
        audio_bytes = _download_bytes(primary_url or backup_url)
    except Exception:
        if not backup_url or backup_url == primary_url:
            raise
        audio_bytes = _download_bytes(backup_url)

    cache_path.write_bytes(audio_bytes)
    return {
        "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
        "mime_type": "audio/mpeg",
        "provider": "ttsmaker",
        "model": "ttsmaker-v2",
        "voice": f"ttsmaker:{vid}",
        "voice_id": vid,
        "cached": False,
    }


def test_ttsmaker_api_key(api_key: str) -> dict[str, Any]:
    """Validate a TTSMaker API v2 key via get-token-status without exposing secrets."""
    key = (api_key or "").strip()
    if not key:
        return {"ok": False, "message": "TTSMaker API 키를 입력해 주세요."}

    qs = urllib.parse.urlencode({"api_key": key})
    try:
        res = _http_json(f"{TTSMAKER_API_BASE}/get-token-status?{qs}", timeout=15)
    except Exception as exc:
        return {"ok": False, "message": str(exc)}

    if res.get("error_code") != 0:
        return {
            "ok": False,
            "message": f"TTSMaker 키 확인 실패: {res.get('msg') or res.get('error_summary') or res.get('error_code')}",
        }

    if res.get("is_demo_key"):
        return {
            "ok": False,
            "is_demo_key": True,
            "message": "데모 키는 고정 영어 테스트 문구만 허용되어 한국어 강의에 쓸 수 없습니다. TTSMaker Pro/Studio 개인 API 키를 입력해 주세요.",
        }

    acct = res.get("account_status") or {}
    avail = int(acct.get("available_quota") or 0)
    return {
        "ok": True,
        "available_quota": avail,
        "message": f"TTSMaker API 연결 성공! (#5801 수빈 사용 가능 · 잔여 {avail:,}자)",
    }


def fetch_voice_sample(voice_id: int = TTSMAKER_DEFAULT_VOICE_ID) -> bytes:
    """Download and cache the official TTSMaker voice sample MP3 from allowlisted URLs."""
    ensure_dirs()
    vid = int(voice_id)
    sample_url = TTSMAKER_SAMPLE_URLS.get(vid)
    if not sample_url:
        raise ValueError(f"지원되지 않는 TTSMaker 샘플 음성 ID입니다: {voice_id}")

    cache_path = TTS_CACHE_DIR / f"sample_{vid}.mp3"
    if cache_path.exists() and cache_path.stat().st_size > 0:
        return cache_path.read_bytes()

    data = _download_bytes(sample_url, timeout=20)
    cache_path.write_bytes(data)
    return data
