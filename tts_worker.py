"""Persistent UTF-8 JSON-lines worker for Supertonic ONNX TTS, Gemini TTS, and SymPy graph points."""
from __future__ import annotations

import base64
import contextlib
import json
import os
import sys
import threading

# 목소리 코드(backend 폴더)는 이 파일 옆에 있다. 원래 suchinam-math-tutor 프로젝트에서 복사해 왔다.
# 그 프로젝트가 바뀌어도 여기 튜터 목소리는 그대로 나온다. (파이썬 실행기는 server.mjs의 PY_EXE)
HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

# Reserve original stdout strictly for UTF-8 JSON-lines protocol; route all library prints to stderr
REAL_STDOUT = sys.stdout
sys.stdout = sys.stderr

from backend import config, gemini_service, math_verify, tts_service


def _emit(obj: dict) -> None:
    REAL_STDOUT.write(json.dumps(obj, ensure_ascii=False) + "\n")
    REAL_STDOUT.flush()


def _bg_warmup() -> None:
    try:
        tts_service.warmup_supertonic()
    except Exception:
        pass


def _handle(req: dict) -> dict:
    req_id = req.get("id")
    op = req.get("op")
    try:
        if True:
            if op == "voices":
                return {
                    "id": req_id,
                    "ok": True,
                    "supertonic": tts_service.is_supertonic_available(),
                }
            if op == "tts":
                text = str(req.get("text") or "").strip()
                voice = str(req.get("voice") or config.DEFAULT_TTS_VOICE).strip()
                if not text:
                    return {"id": req_id, "ok": False, "error": "empty text"}
                if tts_service.parse_supertonic_voice(voice):
                    res = tts_service.generate_supertonic_tts(text, voice_name=voice)
                    return {
                        "id": req_id,
                        "ok": True,
                        "b64": res["audio_base64"],
                        "mime": res.get("mime_type") or "audio/mpeg",
                    }
                if voice in config.GEMINI_VOICE_IDS:
                    res = gemini_service.generate_scene_tts(text, voice=voice, lang=str(req.get("lang") or ""))
                    return {
                        "id": req_id,
                        "ok": True,
                        "b64": res["audio_base64"],
                        "mime": res.get("mime_type") or "audio/mpeg",
                        "usage": res.get("usage"),
                        "model": res.get("model"),
                    }
                return {"id": req_id, "ok": False, "error": f"unsupported voice: {voice}"}

            if op == "sample":
                voice = str(req.get("voice") or config.DEFAULT_TTS_VOICE).strip()
                if tts_service.parse_supertonic_voice(voice):
                    raw, mime = tts_service.generate_supertonic_sample(voice)
                    return {
                        "id": req_id,
                        "ok": True,
                        "b64": base64.b64encode(raw).decode("ascii"),
                        "mime": mime or "audio/mpeg",
                    }
                if voice in config.GEMINI_VOICE_IDS:
                    raw, usage, model = gemini_service.generate_gemini_voice_sample_with_usage(voice)
                    mime = "audio/wav" if raw[:4] == b"RIFF" else "audio/mpeg"
                    return {
                        "id": req_id,
                        "ok": True,
                        "b64": base64.b64encode(raw).decode("ascii"),
                        "mime": mime,
                        "usage": usage,
                        "model": model,
                    }
                return {"id": req_id, "ok": False, "error": f"unsupported sample voice: {voice}"}

            if op == "graph":
                spec = req.get("spec")
                if not isinstance(spec, dict) or not spec.get("curves"):
                    return {"id": req_id, "ok": True, "graph": None}
                computed = math_verify.compute_axes_curve_data(spec)
                valid = [
                    cv for cv in (computed.get("curves") or [])
                    if isinstance(cv, dict) and len(cv.get("computed_samples") or []) >= 2
                ]
                if not valid:
                    return {"id": req_id, "ok": True, "graph": None}
                computed["curves"] = valid
                computed["caption"] = str(spec.get("caption") or "")
                return {"id": req_id, "ok": True, "graph": computed}

            return {"id": req_id, "ok": False, "error": f"unknown op: {op}"}
    except Exception as exc:
        return {"id": req_id, "ok": False, "error": str(exc)}


def main() -> None:
    threading.Thread(target=_bg_warmup, daemon=True).start()
    _emit({"ready": True})
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception as exc:
            _emit({"id": None, "ok": False, "error": f"bad json: {exc}"})
            continue
        _emit(_handle(req))


if __name__ == "__main__":
    main()
