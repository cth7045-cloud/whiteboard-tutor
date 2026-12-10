"""Convert LaTeX and inline math notation into natural spoken Korean for TTS engines."""
from __future__ import annotations

import re

_LETTER_KO: dict[str, str] = {
    "a": "에이", "b": "비", "c": "씨", "d": "디", "e": "이",
    "f": "에프", "g": "지", "h": "에이치", "i": "아이", "j": "제이",
    "k": "케이", "l": "엘", "m": "엠", "n": "엔", "o": "오",
    "p": "피", "q": "큐", "r": "알", "s": "에스", "t": "티",
    "u": "유", "v": "브이", "w": "더블유", "x": "엑스", "y": "와이", "z": "제트",
    "A": "에이", "B": "비", "C": "씨", "D": "디", "E": "이",
    "F": "에프", "G": "지", "H": "에이치", "I": "아이", "J": "제이",
    "K": "케이", "L": "엘", "M": "엠", "N": "엔", "O": "오",
    "P": "피", "Q": "큐", "R": "알", "S": "에스", "T": "티",
    "U": "유", "V": "브이", "W": "더블유", "X": "엑스", "Y": "와이", "Z": "제트",
}

_GREEK_KO: dict[str, str] = {
    "theta": "세타", "alpha": "알파", "beta": "베타", "gamma": "감마",
    "delta": "델타", "Delta": "델타", "epsilon": "입실론", "varepsilon": "입실론",
    "zeta": "제타", "eta": "에타", "lambda": "람다", "mu": "뮤",
    "pi": "파이", "Pi": "파이", "sigma": "시그마", "Sigma": "시그마",
    "tau": "타우", "phi": "파이", "varphi": "파이", "Phi": "파이",
    "psi": "프사이", "omega": "오메가", "Omega": "오메가",
}

_SUP_CHARS: dict[str, str] = {
    "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
    "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
    "⁺": "+", "⁻": "-", "⁼": "=", "⁽": "(", "⁾": ")",
    "ᵃ": "a", "ᵇ": "b", "ᶜ": "c", "ᵈ": "d", "ᵉ": "e", "ᶠ": "f",
    "ᵍ": "g", "ʰ": "h", "ⁱ": "i", "ʲ": "j", "ᵏ": "k", "ˡ": "l",
    "ᵐ": "m", "ⁿ": "n", "ᵒ": "o", "ᵖ": "p", "ʳ": "r", "ˢ": "s",
    "ᵗ": "t", "ᵘ": "u", "ᵛ": "v", "ʷ": "w", "ˣ": "x", "ʸ": "y", "ᶻ": "z",
}

_SUB_CHARS: dict[str, str] = {
    "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
    "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
    "₊": "+", "₋": "-", "₌": "=", "₍": "(", "₎": ")",
    "ₐ": "a", "ₑ": "e", "ₕ": "h", "ᵢ": "i", "ⱼ": "j", "ₖ": "k",
    "ₗ": "l", "ₘ": "m", "ₙ": "n", "ₒ": "o", "ₚ": "p", "ᵣ": "r",
    "ₛ": "s", "ₜ": "t", "ᵤ": "u", "ᵥ": "v", "ₓ": "x",
}

_DIGIT_HAS_BATCHIM: dict[str, bool] = {
    "0": True, "1": True, "2": False, "3": True, "4": False,
    "5": False, "6": True, "7": True, "8": True, "9": False,
}


def _topic_particle(korean_text: str) -> str:
    """Return '은' if the last spoken syllable/digit has a batchim, else '는'."""
    s = korean_text.strip()
    if not s:
        return "는"
    last = s[-1]
    code = ord(last)
    if 0xAC00 <= code <= 0xD7A3:
        return "은" if ((code - 0xAC00) % 28) != 0 else "는"
    if last in _DIGIT_HAS_BATCHIM:
        return "은" if _DIGIT_HAS_BATCHIM[last] else "는"
    return "는"


def _normalize_unicode_scripts(text: str) -> str:
    """Convert Unicode superscript/subscript runs back into ^... and _... before speech rules."""
    out: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch in _SUP_CHARS:
            buf = [_SUP_CHARS[ch]]
            i += 1
            while i < n and text[i] in _SUP_CHARS:
                buf.append(_SUP_CHARS[text[i]])
                i += 1
            tok = "".join(buf)
            out.append(f"^{tok}" if len(tok) == 1 else f"^{{{tok}}}")
        elif ch in _SUB_CHARS:
            buf = [_SUB_CHARS[ch]]
            i += 1
            while i < n and text[i] in _SUB_CHARS:
                buf.append(_SUB_CHARS[text[i]])
                i += 1
            tok = "".join(buf)
            out.append(f"_{tok}" if len(tok) == 1 else f"_{{{tok}}}")
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def _replace_balanced_cmd(text: str, cmd: str, handler) -> str:
    """Find LaTeX commands like \\frac{a}{b} with nested braces safely."""
    pattern = re.compile(r"\\" + cmd + r"\b")
    pos = 0
    out: list[str] = []
    while True:
        m = pattern.search(text, pos)
        if not m:
            out.append(text[pos:])
            break
        out.append(text[pos:m.start()])
        idx = m.end()
        args: list[str] = []
        ok = True
        for _ in range(handler.__code__.co_argcount):
            while idx < len(text) and text[idx].isspace():
                idx += 1
            if idx >= len(text) or text[idx] != "{":
                ok = False
                break
            depth = 1
            start_arg = idx + 1
            idx += 1
            while idx < len(text) and depth > 0:
                if text[idx] == "{":
                    depth += 1
                elif text[idx] == "}":
                    depth -= 1
                idx += 1
            if depth != 0:
                ok = False
                break
            args.append(text[start_arg : idx - 1])
        if ok:
            out.append(handler(*args))
            pos = idx
        else:
            out.append(m.group(0))
            pos = m.end()
    return "".join(out)


def _convert_math_expr(expr: str) -> str:
    """Convert a LaTeX or math expression (without outer $) into spoken Korean."""
    s = _normalize_unicode_scripts(expr.strip())
    if not s:
        return ""

    # Common named operators & functions
    s = re.sub(r"\\operatorname\{Re\}\s*\(([^)]+)\)", lambda m: f"실수부 {_convert_math_expr(m.group(1))}", s)
    s = re.sub(r"\\operatorname\{Im\}\s*\(([^)]+)\)", lambda m: f"허수부 {_convert_math_expr(m.group(1))}", s)
    s = re.sub(r"\\operatorname\{([^{}]+)\}", r" \1 ", s)
    s = re.sub(r"\\text\{([^{}]+)\}", r" \1 ", s)
    s = re.sub(r"\\(?:mathrm|mathbf|mathit|mathbb)\{([^{}]+)\}", r"\1", s)
    s = re.sub(r"\\gcd\s*\(([^,]+),\s*([^)]+)\)", lambda m: f"{_convert_math_expr(m.group(1))}와 {_convert_math_expr(m.group(2))}의 최대공약수", s)
    s = re.sub(r"\\lcm\s*\(([^,]+),\s*([^)]+)\)", lambda m: f"{_convert_math_expr(m.group(1))}와 {_convert_math_expr(m.group(2))}의 최소공배수", s)

    # Fractions & roots (nested-safe)
    for _ in range(3):
        s = _replace_balanced_cmd(s, "dfrac", lambda a, b: f" {_convert_math_expr(b)} 분의 {_convert_math_expr(a)} ")
        s = _replace_balanced_cmd(s, "frac", lambda a, b: f" {_convert_math_expr(b)} 분의 {_convert_math_expr(a)} ")
        s = re.sub(r"\\sqrt\[([^\]]+)\]\{([^{}]+)\}", lambda m: f" {_convert_math_expr(m.group(1))}제곱근 {_convert_math_expr(m.group(2))} ", s)
        s = _replace_balanced_cmd(s, "sqrt", lambda a: f" 루트 {_convert_math_expr(a)} ")

    # Spacing / delimiters
    s = re.sub(r"\\q?quad", " ", s)
    s = re.sub(r"\\[,;:!]", " ", s)
    s = re.sub(r"\\(?:left|right)\s*", "", s)
    s = re.sub(r"\\(?:big|Big|bigg|Bigg)[lr]?", "", s)
    s = re.sub(r"\\(?:cdots|ldots|dots)", " 등등 ", s)

    # Named functions (with optional backslash)
    fn_map = [
        (r"\\?sin\b", " 사인 "),
        (r"\\?cos\b", " 코사인 "),
        (r"\\?tan\b", " 탄젠트 "),
        (r"\\?sec\b", " 시컨트 "),
        (r"\\?csc\b", " 코시컨트 "),
        (r"\\?cot\b", " 코탄젠트 "),
        (r"\\?log\b", " 로그 "),
        (r"\\?ln\b", " 자연로그 "),
        (r"\\?exp\b", " 익스포넨셜 "),
        (r"\\lim\b", " 리미트 "),
        (r"\\sum\b", " 시그마 "),
        (r"\\prod\b", " 곱 "),
        (r"\\int\b", " 적분 "),
    ]
    for pat, rep in fn_map:
        s = re.sub(pat, rep, s)

    # Greek letters (backslash form and raw unicode)
    for g_cmd, g_ko in _GREEK_KO.items():
        s = re.sub(r"\\" + g_cmd + r"\b", f" {g_ko} ", s)
    for u_ch, u_ko in [
        ("θ", "세타"), ("α", "알파"), ("β", "베타"), ("γ", "감마"), ("δ", "델타"), ("Δ", "델타"),
        ("ε", "입실론"), ("ζ", "제타"), ("λ", "람다"), ("μ", "뮤"), ("π", "파이"),
        ("σ", "시그마"), ("Σ", "시그마"), ("τ", "타우"), ("φ", "파이"), ("Φ", "파이"),
        ("ω", "오메가"), ("Ω", "오메가"),
    ]:
        s = s.replace(u_ch, f" {u_ko} ")

    # LaTeX relations & symbols -> normalized tokens before spacing
    latex_syms = [
        (r"\\leq\b|\\le\b|≤", " 이하 "),
        (r"\\geq\b|\\ge\b|≥", " 이상 "),
        (r"\\neq\b|≠", " 같지 않다 "),
        (r"\\approx\b|≈", " 약 "),
        (r"\\equiv\b|≡", " 합동 "),
        (r"\\times\b|×", " 곱하기 "),
        (r"\\cdot\b|·", " 곱하기 "),
        (r"\\div\b|÷", " 나누기 "),
        (r"\\pm\b|±", " 플러스 마이너스 "),
        (r"\\infty\b|∞", " 무한대 "),
        (r"\\implies\b|\\Rightarrow\b|⇒", " 이므로 "),
        (r"\\iff\b|\\Leftrightarrow\b|⇔", " 동치 "),
        (r"\\to\b|\\rightarrow\b|→", " 에서 "),
        (r"\\leftarrow\b|←", " 왼쪽 "),
        (r"\\in\b|∈", " 속하는 "),
        (r"\\notin\b|∉", " 속하지 않는 "),
        (r"\\subset\b|⊂", " 부분집합 "),
        (r"\\cup\b|∪", " 합집합 "),
        (r"\\cap\b|∩", " 교집합 "),
        (r"\\forall\b|∀", " 모든 "),
        (r"\\exists\b|∃", " 존재하는 "),
        (r"\\partial\b|∂", " 편미분 "),
        (r"\\nabla\b|∇", " 나블라 "),
    ]
    for pat, rep in latex_syms:
        s = re.sub(pat, rep, s)

    # Separate digits stuck directly to letters/Greek (e.g., 2x -> 2 x, 10 파이 -> 10 파이)
    s = re.sub(r"(\d)([A-Za-z])", r"\1 \2", s)
    # Split multi-letter math variables like yi, mg, ab ONLY when not a known Hangul/English word (keep pi/gcd/lcm safe)
    def _split_vars(m: re.Match[str]) -> str:
        w = m.group(0)
        if w.lower() in {"re", "im", "gcd", "lcm", "max", "min", "det", "rad", "deg"}:
            return f" {w} "
        return " ".join(_LETTER_KO.get(c, c) for c in w)

    # Chained inequalities like 0 < r < 1 or a < b < c before reading single < >
    s = re.sub(
        r"([^<>=,\s]+)\s*<\s*([^<>=,\s]+)\s*<\s*([^<>=,\s]+)",
        lambda m: f" {_convert_math_expr(m.group(1))}보다 크고 {_convert_math_expr(m.group(3))}보다 작은 {_convert_math_expr(m.group(2))} ",
        s,
    )

    # Simple inline numeric/symbolic slash fractions a/b
    s = re.sub(
        r"(?<![A-Za-z0-9_])([A-Za-z0-9]+)\s*/\s*([A-Za-z0-9]+)(?![A-Za-z0-9_])",
        lambda m: f" {_convert_math_expr(m.group(2))} 분의 {_convert_math_expr(m.group(1))} ",
        s,
    )

    # Powers: ^2, ^3, ^{-1}, ^{n}, ^k
    def _pow_rep(m: re.Match[str]) -> str:
        exp = m.group(1).strip()
        if exp == "2":
            return " 제곱"
        if exp == "3":
            return " 세제곱"
        if exp in {"-1", "(-1)"}:
            return " 마이너스 1제곱"
        return f"의 {_convert_math_expr(exp)} 제곱"

    s = re.sub(r"\^\{([^{}]+)\}", _pow_rep, s)
    s = re.sub(r"\^([A-Za-z0-9])", _pow_rep, s)

    # Subscripts: b_1, b_{1}, F_x
    s = re.sub(r"_\{([^{}]+)\}", lambda m: f" {_convert_math_expr(m.group(1))}", s)
    s = re.sub(r"_([A-Za-z0-9])", lambda m: f" {_convert_math_expr(m.group(1))}", s)

    # Prime f'(x)
    s = re.sub(r"([A-Za-z])\s*'", lambda m: f"{_LETTER_KO.get(m.group(1), m.group(1))} 프라임 ", s)

    # Coordinate / comma pairs inside parentheses: (-1, 1), (x, y), (a, b)
    s = re.sub(r",\s*", " 콤마 ", s)

    # Convert remaining ASCII variable names into Korean letter readings
    s = re.sub(r"\b[A-Za-z]{1,4}\b", _split_vars, s)

    # Arithmetic operators + unary minus + comparisons + equality particle
    s = s.replace("+", " 더하기 ")
    # Unary minus right after '=', '(', '콤마', comparison, or at start -> 마이너스
    s = re.sub(r"(^|[\(=<>,]|콤마|보다)\s*-\s*", r"\1 마이너스 ", s)
    s = s.replace("-", " 빼기 ")
    s = s.replace("*", " 곱하기 ")
    s = s.replace("<", "보다 작고 ")
    s = s.replace(">", "보다 크고 ")

    # Equality '=' with topic particle on LHS
    while "=" in s:
        idx = s.find("=")
        lhs = s[:idx].rstrip()
        rhs = s[idx + 1 :].lstrip()
        # Strip opening paren clutter check for particle only
        part = _topic_particle(lhs)
        s = f"{lhs}{part} {rhs}"

    # Remove parentheses & stray LaTeX braces/backslashes cleanly
    s = re.sub(r"\\([A-Za-z]+)", r" \1 ", s)
    s = s.replace("(", " ").replace(")", " ").replace("{", " ").replace("}", " ")
    s = s.replace("[", " ").replace("]", " ").replace("|", " ").replace("$", "")
    s = re.sub(r"\s{2,}", " ", s).strip()
    return s


def math_to_korean_speech(text: str) -> str:
    """Convert mixed Korean/LaTeX lecture narration into natural TTS-ready Korean speech."""
    raw = str(text or "")
    if not raw.strip():
        return ""

    # 1. Strip markdown formatting markers while preserving math delimiters
    s = re.sub(r"[*_`#]+", " ", raw)

    # 2. Convert display $$...$$ and inline $...$ blocks cleanly
    s = re.sub(r"\$\$([\s\S]+?)\$\$", lambda m: f" {_convert_math_expr(m.group(1))} ", s)
    s = re.sub(r"\$([^\n$]+?)\$", lambda m: f" {_convert_math_expr(m.group(1))} ", s)

    # 3. Clean leftover Unicode superscripts/subscripts or unwrapped inline math tokens in prose
    s = _normalize_unicode_scripts(s)

    # Unwrapped LaTeX commands outside $...$
    for pat, rep in [
        (r"\\operatorname\{Re\}", "실수부 "),
        (r"\\operatorname\{Im\}", "허수부 "),
        (r"\\q?quad", " "),
        (r"\\neq\b|≠", " 같지 않다 "),
        (r"\\leq\b|\\le\b|≤", " 이하 "),
        (r"\\geq\b|\\ge\b|≥", " 이상 "),
        (r"\\approx\b|≈", " 약 "),
        (r"\\times\b|×", " 곱하기 "),
        (r"\\div\b|÷", " 나누기 "),
        (r"\\pm\b|±", " 플러스 마이너스 "),
        (r"\\infty\b|∞", " 무한대 "),
        (r"\\implies\b|\\Rightarrow\b|⇒", " 이므로 "),
        (r"\\iff\b|\\Leftrightarrow\b|⇔", " 동치 "),
        (r"\\to\b|\\rightarrow\b|→", " 에서 "),
        (r"\\leftarrow\b|←", " "),
    ]:
        s = re.sub(pat, rep, s)
    for g_cmd, g_ko in _GREEK_KO.items():
        s = re.sub(r"\\" + g_cmd + r"\b", f" {g_ko} ", s)
    for u_ch, u_ko in [
        ("θ", "세타"), ("α", "알파"), ("β", "베타"), ("γ", "감마"), ("δ", "델타"), ("Δ", "델타"),
        ("π", "파이"), ("σ", "시그마"), ("Σ", "시그마"), ("ω", "오메가"), ("ζ", "제타"),
    ]:
        s = s.replace(u_ch, f" {u_ko} ")

    # Unwrapped numeric fractions (e.g. 실수부 1/2 직선 -> 실수부 2 분의 1 직선, 10/12 -> 12 분의 10)
    # Guard against ratios/dates or words
    s = re.sub(
        r"(?<![A-Za-z0-9./-])(\d+)\s*/\s*(\d+)(?![A-Za-z0-9./-])",
        lambda m: f"{m.group(2)} 분의 {m.group(1)}",
        s,
    )
    # Unwrapped coordinates like (-1, 1) or (3, 9)
    s = re.sub(
        r"\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)",
        lambda m: f" {m.group(1).replace('-', '마이너스 ')} 콤마 {m.group(2).replace('-', '마이너스 ')} ",
        s,
    )
    # Unwrapped exponents / subscripts like x^2, a_1
    s = re.sub(
        r"\b([A-Za-z])\s*\^\{?2\}?",
        lambda m: f"{_LETTER_KO.get(m.group(1), m.group(1))} 제곱",
        s,
    )
    s = re.sub(
        r"\b([A-Za-z])\s*\^\{?3\}?",
        lambda m: f"{_LETTER_KO.get(m.group(1), m.group(1))} 세제곱",
        s,
    )
    s = re.sub(
        r"\b([A-Za-z])_\{?([A-Za-z0-9]+)\}?",
        lambda m: f"{_LETTER_KO.get(m.group(1), m.group(1))} {_LETTER_KO.get(m.group(2), m.group(2))}",
        s,
    )

    # Unwrapped equations like x^2 = 4 or r=2
    s = re.sub(
        r"\b([A-Za-z])\s*=\s*(-?\d+(?:\.\d+)?)",
        lambda m: (
            f"{_LETTER_KO[m.group(1)]}{_topic_particle(_LETTER_KO[m.group(1)])} "
            f"{m.group(2).replace('-', '마이너스 ')}"
        ),
        s,
    )

    # Single-letter math variable attached directly to a Korean particle (e.g. "x와", "y의", "r을", "A는")
    s = re.sub(
        r"(?<![A-Za-z0-9])([A-Za-z])(?=(?:이|가|은|는|을|를|와|과|의|에|로|으로|도|만|까지|부터)\b|\s|$)",
        lambda m: _LETTER_KO.get(m.group(1), m.group(1)) if m.group(1) not in {"a", "I"} or re.match(r"^(?:이|가|은|는|을|를|와|과|의)", s[m.end():]) else m.group(1),
        s,
    )

    # Final cleanup: drop any characters Supertonic silently skips or reads awkwardly
    for bad in ("$", "\\", "{", "}", "[", "]", "|", "∈", "∀", "∃", "∂", "∇", "∫", "√"):
        s = s.replace(bad, " " if bad != "√" else "루트 ")
    s = re.sub(r"\s{2,}", " ", s).strip()
    return s
