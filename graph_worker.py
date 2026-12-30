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


def _limit_memory(extra_mb: int = 256) -> None:
    """계산 하나가 서버의 메모리를 다 쓰지 못하게, 지금 쓰는 만큼에 조금만 더 허락한다 (리눅스에서만)."""
    try:
        import resource

        with open("/proc/self/statm") as f:
            now = int(f.read().split()[0]) * resource.getpagesize()
        resource.setrlimit(resource.RLIMIT_AS, (now + extra_mb * 1024 * 1024,) * 2)
    except (ImportError, OSError, ValueError):
        pass


# 진짜 SymPy로 하는 점검: 렌더가 새 버전을 만들 때 돌린다. 하나라도 틀리면 새 버전이 켜지지 않고 앞 버전이 그대로 돈다.
#   python graph_worker.py --check
GOOD = {
    "x^2": 4, "(x-1)(x-3)": -1, "x^3-3x": 2, "2sin(x)": 1.8186, "tan x": -2.185, "log(x)/log(2)": 1, "2^x": 4, "y = 2x-1": 3,
    "f(x) = x**2/4": 1, "sqrt(9-x^2)": 2.2361, "abs(x-5)": 3, "exp(-x^2/2)": 0.1353, "e^x": 7.3891, "x e^x": 14.7781, "3x^2-pi": 8.8584,
    "ln(x)+1/x": 1.1931, "Piecewise((x, x<0), (x^2, True))": 4, "max(x, 1)": 2, "sin(x)^2+cos(x)^2": 1,
}
BAD = ("foo(x)", "x.y", "x_1", "x;1", "'x'", "[x]", "x=1", "x" * 400)


def _check() -> int:
    wrong = []
    for text, want in GOOD.items():
        g = _handle({"op": "graph", "spec": {"curves": [{"expr": text}], "x_range": [-4, 4]}}).get("graph") or {}
        at = [p for c in g.get("curves") or [] for p in c["computed_samples"] if p and abs(p[0] - 2) < 0.03]
        fn = math_verify._safe_parse(text.split("=")[-1] if "=" in text else text)
        got = float(fn.subs(math_verify.SAFE_LOCALS["x"], 2))
        if not at or abs(got - want) > 1e-3:
            wrong.append(f"{text}: {got} (맞는 값 {want}), 점 {len(at)}개")
    for text in BAD:
        r = _handle({"op": "graph", "spec": {"curves": [{"expr": text}]}})
        if not r.get("ok") or r.get("graph"):
            wrong.append(f"그려지면 안 되는 식: {text[:20]}")
    if math_verify.verify_equivalence("(x+1)^2", "x^2+2x+1").get("verified") is not True:
        wrong.append("검산")
    print("그래프 계산 점검:", "통과" if not wrong else wrong, file=REAL_STDOUT)
    return 1 if wrong else 0


def main() -> None:
    _limit_memory()
    if "--check" in sys.argv[1:]:
        sys.exit(_check())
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
