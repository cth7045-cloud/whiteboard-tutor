"""Safe symbolic math verification using SymPy (zero raw eval)."""
from __future__ import annotations

import copy
import math
import re
from typing import Any

import sympy as sp
from backend.expr_guard import FUNCTIONS, check_expr
from sympy.parsing.sympy_parser import (
    convert_xor,
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)

SAFE_TRANSFORMS = standard_transformations + (
    implicit_multiplication_application,
    convert_xor,
)

SAFE_LOCALS: dict[str, Any] = {
    "x": sp.Symbol("x"),
    "y": sp.Symbol("y"),
    "z": sp.Symbol("z"),
    "t": sp.Symbol("t"),
    "n": sp.Symbol("n", integer=True),
    "k": sp.Symbol("k", integer=True),
    "a": sp.Symbol("a"),
    "b": sp.Symbol("b"),
    "c": sp.Symbol("c"),
    "r": sp.Symbol("r"),
    "theta": sp.Symbol("theta"),
    "pi": sp.pi,
    "e": sp.E,
    "E": sp.E,
    "I": sp.I,
    "i": sp.I,
    "oo": sp.oo,
    "sin": sp.sin,
    "cos": sp.cos,
    "tan": sp.tan,
    "sec": sp.sec,
    "csc": sp.csc,
    "cot": sp.cot,
    "asin": sp.asin,
    "acos": sp.acos,
    "atan": sp.atan,
    "sinh": sp.sinh,
    "cosh": sp.cosh,
    "tanh": sp.tanh,
    "exp": sp.exp,
    "log": sp.log,
    "ln": sp.log,
    "sqrt": sp.sqrt,
    "abs": sp.Abs,
    "Abs": sp.Abs,
    "factorial": sp.factorial,
    "binomial": sp.binomial,
    "Sum": sp.Sum,
    "integrate": sp.integrate,
    "diff": sp.diff,
    "limit": sp.limit,
    "Rational": sp.Rational,
}


# 식을 읽는 동안 쓸 수 있는 이름은 이것뿐이다 (SymPy가 스스로 붙이는 이름 + 수학 함수). 파이썬 기본 함수는 없다
SAFE_GLOBALS: dict[str, Any] = {
    "__builtins__": {},
    "Integer": sp.Integer,
    "Float": sp.Float,
    "Rational": sp.Rational,
    "Symbol": sp.Symbol,
    "Function": sp.Function,
    "factorial": sp.factorial,
    "factorial2": sp.factorial2,
    "max": sp.Max,
    "min": sp.Min,
    **{name: getattr(sp, name) for name in FUNCTIONS if hasattr(sp, name)},
}


def _sanitize_expr_text(expr: str) -> str:
    text = (expr or "").strip()
    # Clean common LaTeX-ish leftovers just in case
    text = text.replace("\\cdot", "*").replace("\\times", "*").replace("÷", "/").replace("×", "*").replace("−", "-")
    text = text.replace("π", "pi").replace("θ", "theta")
    return check_expr(text, SAFE_LOCALS)


def _safe_parse(expr: str) -> sp.Expr:
    cleaned = _sanitize_expr_text(expr)
    return parse_expr(cleaned, local_dict=dict(SAFE_LOCALS), global_dict=dict(SAFE_GLOBALS), transformations=SAFE_TRANSFORMS, evaluate=True)


def verify_equivalence(lhs: str, rhs: str) -> dict[str, Any]:
    """Check whether lhs == rhs symbolically or numerically."""
    try:
        left = _safe_parse(lhs)
        right = _safe_parse(rhs)
        diff = sp.simplify(left - right)
        if diff == 0:
            return {
                "verified": True,
                "lhs": str(left),
                "rhs": str(right),
                "simplified": "0",
                "note": "SymPy 기호 검산 통과 (좌변 - 우변 = 0)",
            }

        # Try trigonometric / expanded / complex simplification
        diff_trig = sp.trigsimp(sp.expand(left - right))
        if diff_trig == 0:
            return {
                "verified": True,
                "lhs": str(left),
                "rhs": str(right),
                "simplified": "0",
                "note": "SymPy 삼각/전개 검산 통과",
            }

        # Numeric fallback for constant expressions
        if not diff.free_symbols:
            num = complex(diff.evalf())
            if abs(num) < 1e-7:
                return {
                    "verified": True,
                    "lhs": str(left),
                    "rhs": str(right),
                    "simplified": str(diff),
                    "note": "SymPy 수치 검산 통과 (오차 < 1e-7)",
                }

        return {
            "verified": False,
            "lhs": str(left),
            "rhs": str(right),
            "simplified": str(diff),
            "note": f"기호 차이 존재: {diff}",
        }
    except Exception as exc:
        return {
            "verified": False,
            "lhs": lhs,
            "rhs": rhs,
            "simplified": "",
            "note": f"검산 파싱 참고: {exc}",
        }


def simplify_expression(expr: str) -> dict[str, Any]:
    try:
        parsed = _safe_parse(expr)
        simplified = sp.simplify(parsed)
        return {
            "ok": True,
            "input": str(parsed),
            "simplified": str(simplified),
            "latex": sp.latex(simplified),
        }
    except Exception as exc:
        return {"ok": False, "input": expr, "simplified": "", "latex": "", "error": str(exc)}


# ---------------------------------------------------------------------------
# SymPy Computed Graphs, Critical Points, Tangents & Integrals
# ---------------------------------------------------------------------------

def _format_num(val: float) -> str:
    if abs(val) < 1e-6:
        return "0"
    if abs(val - round(val)) < 1e-4:
        return str(int(round(val)))
    return f"{val:.2f}".rstrip("0").rstrip(".")


def _safe_real_solutions(
    expr_sym: sp.Expr, var: sp.Symbol, xmin: float, xmax: float, limit: int = 4
) -> list[float]:
    if len(str(expr_sym)) > 160:
        return []
    candidates: list[float] = []
    try:
        sol = sp.solveset(expr_sym, var, domain=sp.Interval(xmin, xmax))
        if isinstance(sol, sp.FiniteSet):
            for item in sol:
                c = complex(item.evalf())
                if abs(c.imag) < 1e-7:
                    candidates.append(float(c.real))
        elif hasattr(sp, "ConditionSet") and isinstance(sol, sp.ConditionSet):
            sol2 = sp.solve(expr_sym, var)
            for item in sol2:
                c = complex(item.evalf())
                if abs(c.imag) < 1e-7:
                    candidates.append(float(c.real))
    except Exception:
        try:
            sol2 = sp.solve(expr_sym, var)
            for item in sol2:
                c = complex(item.evalf())
                if abs(c.imag) < 1e-7:
                    candidates.append(float(c.real))
        except Exception:
            return []

    filtered: list[float] = []
    for v in sorted(candidates):
        if xmin - 1e-6 <= v <= xmax + 1e-6:
            if not any(abs(v - prev) < 1e-3 for prev in filtered):
                filtered.append(round(v, 4))
        if len(filtered) >= limit:
            break
    return filtered


def _has_near_point(points: list[dict[str, Any]], x_val: float, y_val: float, tol: float = 0.18) -> bool:
    for pt in points:
        try:
            if abs(float(pt.get("x", 0)) - x_val) < tol and abs(float(pt.get("y", 0)) - y_val) < tol:
                return True
        except Exception:
            continue
    return False


def compute_axes_curve_data(cfg: dict[str, Any]) -> dict[str, Any]:
    """Symbolically parse and numerically sample axes_curve graphs, roots, extrema, tangents & areas."""
    out = copy.deepcopy(cfg) if isinstance(cfg, dict) else {}
    xr = out.get("x_range") or [-4.0, 4.0]
    try:
        xmin, xmax = float(xr[0]), float(xr[1])
    except Exception:
        xmin, xmax = -4.0, 4.0
    if xmax <= xmin:
        xmin, xmax = -4.0, 4.0
    out["x_range"] = [xmin, xmax]

    curves = list(out.get("curves") or [])
    points = list(out.get("points") or [])
    x_sym = SAFE_LOCALS["x"]

    parsed_curves: list[tuple[int, sp.Expr, Any]] = []
    all_finite_ys: list[float] = []
    n_samples = 180

    # Estimate y_span for discontinuity check
    yr_given = out.get("y_range")
    y_span_est = 20.0
    if isinstance(yr_given, (list, tuple)) and len(yr_given) == 2:
        try:
            y_span_est = max(4.0, float(yr_given[1]) - float(yr_given[0]))
        except Exception:
            pass

    for c_idx, cv in enumerate(curves):
        if not isinstance(cv, dict):
            continue
        raw_expr = str(cv.get("expr") or "").strip()
        if not raw_expr:
            continue
        # Strip optional 'y =' or 'f(x) =' assignment prefix
        raw_expr = re.sub(r"^(?:y|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\))\s*=\s*", "", raw_expr, flags=re.IGNORECASE)
        try:
            expr_sym = _safe_parse(raw_expr)
            extra_syms = expr_sym.free_symbols - {x_sym}
            if extra_syms:
                continue
            fn = sp.lambdify(x_sym, expr_sym, modules=["math"])
        except Exception:
            continue

        samples: list[list[float] | None] = []
        prev_y: float | None = None
        jump_limit = max(35.0, 3.8 * y_span_est)
        for i in range(n_samples + 1):
            xv = xmin + (xmax - xmin) * (i / n_samples)
            try:
                yv = float(fn(xv))
            except Exception:
                yv = math.nan
            if not math.isfinite(yv) or abs(yv) > 1e4:
                if samples and samples[-1] is not None:
                    samples.append(None)
                prev_y = None
                continue
            if prev_y is not None and abs(yv - prev_y) > jump_limit:
                samples.append(None)
            samples.append([round(xv, 4), round(yv, 4)])
            all_finite_ys.append(yv)
            prev_y = yv

        cv["computed_samples"] = samples
        try:
            cv["sympy_latex"] = sp.latex(expr_sym)
            deriv_sym = sp.diff(expr_sym, x_sym)
            cv["derivative_latex"] = sp.latex(sp.simplify(deriv_sym))
        except Exception:
            deriv_sym = None

        parsed_curves.append((c_idx, expr_sym, fn))

        # Auto-compute roots & extrema for first two curves
        if c_idx < 2:
            for rx in _safe_real_solutions(expr_sym, x_sym, xmin, xmax, limit=4):
                if not _has_near_point(points, rx, 0.0):
                    points.append({
                        "x": rx,
                        "y": 0.0,
                        "label": f"근 ({_format_num(rx)}, 0)",
                        "kind": "root",
                    })
            if deriv_sym is not None:
                for ex in _safe_real_solutions(deriv_sym, x_sym, xmin, xmax, limit=3):
                    try:
                        ey = float(fn(ex))
                    except Exception:
                        continue
                    if math.isfinite(ey) and abs(ey) < 1e3 and not _has_near_point(points, ex, ey):
                        points.append({
                            "x": ex,
                            "y": round(ey, 4),
                            "label": f"극값 ({_format_num(ex)}, {_format_num(ey)})",
                            "kind": "extremum",
                        })

    # Curve-curve intersections
    if len(parsed_curves) >= 2:
        _, expr0, fn0 = parsed_curves[0]
        _, expr1, _ = parsed_curves[1]
        for ix in _safe_real_solutions(expr0 - expr1, x_sym, xmin, xmax, limit=4):
            try:
                iy = float(fn0(ix))
            except Exception:
                continue
            if math.isfinite(iy) and abs(iy) < 1e3 and not _has_near_point(points, ix, iy):
                points.append({
                    "x": ix,
                    "y": round(iy, 4),
                    "label": f"교점 ({_format_num(ix)}, {_format_num(iy)})",
                    "kind": "intersection",
                })

    # Optional tangent line
    tan_cfg = out.get("tangent_at")
    if isinstance(tan_cfg, dict) and parsed_curves:
        c_idx = int(tan_cfg.get("curve_index", 0) or 0)
        match = next((p for p in parsed_curves if p[0] == c_idx), parsed_curves[0])
        _, expr_sym, fn = match
        try:
            x0 = float(tan_cfg.get("x", 0.0))
            y0 = float(fn(x0))
            slope = float(sp.N(sp.diff(expr_sym, x_sym).subs(x_sym, x0)))
            if math.isfinite(y0) and math.isfinite(slope):
                yL = slope * (xmin - x0) + y0
                yR = slope * (xmax - x0) + y0
                out["computed_tangent"] = {
                    "x0": round(x0, 4),
                    "y0": round(y0, 4),
                    "slope": round(slope, 4),
                    "samples": [[xmin, round(yL, 4)], [xmax, round(yR, 4)]],
                    "label": f"접선 (기울기 {_format_num(slope)})",
                }
                if not _has_near_point(points, x0, y0):
                    points.append({
                        "x": round(x0, 4),
                        "y": round(y0, 4),
                        "label": f"접점 ({_format_num(x0)}, {_format_num(y0)})",
                        "kind": "tangent",
                    })
        except Exception:
            pass

    # Optional shaded definite integral
    shade_cfg = out.get("shade_between")
    if isinstance(shade_cfg, dict) and parsed_curves:
        c_idx = int(shade_cfg.get("curve_index", 0) or 0)
        match = next((p for p in parsed_curves if p[0] == c_idx), parsed_curves[0])
        _, expr_sym, fn = match
        try:
            a = float(shade_cfg.get("from", 0.0))
            b = float(shade_cfg.get("to", 1.0))
            if b < a:
                a, b = b, a
            if b > a:
                poly: list[list[float]] = [[round(a, 4), 0.0]]
                n_poly = 60
                poly_ys: list[float] = []
                poly_xs: list[float] = []
                for i in range(n_poly + 1):
                    px = a + (b - a) * (i / n_poly)
                    py = float(fn(px))
                    if math.isfinite(py):
                        poly.append([round(px, 4), round(py, 4)])
                        poly_xs.append(px)
                        poly_ys.append(py)
                poly.append([round(b, 4), 0.0])
                area_val = math.nan
                try:
                    area_val = float(sp.N(sp.integrate(expr_sym, (x_sym, a, b))))
                except Exception:
                    pass
                if not math.isfinite(area_val) and len(poly_xs) >= 2:
                    area_val = sum(
                        0.5 * (poly_ys[k] + poly_ys[k + 1]) * (poly_xs[k + 1] - poly_xs[k])
                        for k in range(len(poly_xs) - 1)
                    )
                if math.isfinite(area_val):
                    out["computed_shade"] = {
                        "from": round(a, 4),
                        "to": round(b, 4),
                        "area": round(area_val, 4),
                        "polygon": poly,
                        "label": f"정적분 = {_format_num(area_val)}",
                    }
        except Exception:
            pass

    # Calibrate y_range if omitted or poorly scaled
    valid_yr = False
    ymin, ymax = -4.0, 6.0
    if isinstance(yr_given, (list, tuple)) and len(yr_given) == 2:
        try:
            ymin, ymax = float(yr_given[0]), float(yr_given[1])
            if ymax > ymin:
                valid_yr = True
        except Exception:
            valid_yr = False

    if all_finite_ys:
        inside_ratio = (
            sum(1 for yv in all_finite_ys if ymin <= yv <= ymax) / len(all_finite_ys)
            if valid_yr
            else 0.0
        )
        if not valid_yr or inside_ratio < 0.15:
            sorted_ys = sorted(all_finite_ys)
            lo_idx = max(0, int(len(sorted_ys) * 0.04))
            hi_idx = min(len(sorted_ys) - 1, int(len(sorted_ys) * 0.96))
            y_lo = min(sorted_ys[lo_idx], 0.0 if abs(sorted_ys[lo_idx]) < 3 else sorted_ys[lo_idx])
            y_hi = max(sorted_ys[hi_idx], 0.0 if abs(sorted_ys[hi_idx]) < 3 else sorted_ys[hi_idx])
            span = max(2.0, y_hi - y_lo)
            ymin = y_lo - span * 0.18
            ymax = y_hi + span * 0.18

    out["y_range"] = [round(ymin, 2), round(ymax, 2)]
    out["curves"] = curves
    out["points"] = points
    if parsed_curves:
        out["computed_by_sympy"] = True
    return out


def enrich_beats_with_computed_math(beats: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Enrich all axes_curve actions in whiteboard beats with SymPy-computed math data."""
    for beat in beats or []:
        if not isinstance(beat, dict):
            continue
        for act in beat.get("board_actions") or []:
            if isinstance(act, dict) and act.get("type") == "axes_curve":
                act["config"] = compute_axes_curve_data(act.get("config") or {})
    return beats
