"""서버(server.mjs)가 켜 두는 파이썬 일꾼: 그래프의 점을 SymPy로 정확히 계산한다. 한 줄에 JSON 하나씩 주고받는다."""
from __future__ import annotations

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

# 원래 stdout은 JSON 줄에만 쓰고, 라이브러리가 찍는 글은 stderr로 보낸다
REAL_STDOUT = sys.stdout
sys.stdout = sys.stderr

from backend import math_verify


def _emit(obj: dict) -> None:
    REAL_STDOUT.write(json.dumps(obj, ensure_ascii=False) + "\n")
    REAL_STDOUT.flush()


def _graph(spec: object) -> dict | None:
    if not isinstance(spec, dict) or not spec.get("curves"):
        return None
    computed = math_verify.compute_axes_curve_data(spec)
    valid = [
        cv for cv in (computed.get("curves") or [])
        if isinstance(cv, dict) and len(cv.get("computed_samples") or []) >= 2
    ]
    if not valid:
        return None
    computed["curves"] = valid
    computed["caption"] = str(spec.get("caption") or "")
    return computed


def _handle(req: dict) -> dict:
    try:
        if req.get("op") != "graph":
            return {"id": req.get("id"), "ok": False, "error": f"unknown op: {req.get('op')}"}
        return {"id": req.get("id"), "ok": True, "graph": _graph(req.get("spec"))}
    except Exception as exc:
        return {"id": req.get("id"), "ok": False, "error": str(exc)}


def main() -> None:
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
