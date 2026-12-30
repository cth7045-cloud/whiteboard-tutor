"""그래프 식 검사: 정해 둔 수학 이름·숫자·기호로만 된 식인지 본다. SymPy에 넘기기 전에 거친다 (표준 라이브러리만 씀)."""
from __future__ import annotations

import re
from typing import Container

# SymPy에서 이름 그대로 가져다 쓰는 함수 (SAFE_LOCALS에 없는 것)
FUNCTIONS = (
    "sign", "floor", "ceiling", "Piecewise", "Max", "Min", "Heaviside", "cbrt", "root", "real_root", "Mod", "erf", "gamma",
    "acot", "asec", "acsc", "sech", "csch", "coth", "asinh", "acosh", "atanh", "Eq", "Ne", "And", "Or",
)
EXTRA = frozenset(FUNCTIONS) | {"max", "min", "True", "False"}
MAX_LEN, MAX_TOKENS, MAX_POWERS = 300, 160, 12
TOKEN = re.compile(
    r"\s+"
    r"|(?P<num>(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d{1,3}(?![A-Za-z0-9.]))?)"
    r"|(?P<name>[A-Za-z]+)"
    r"|(?P<op>\*\*|<=|>=|==|!=|[-+*/^(),<>!])"
)


def check_expr(text: str, names: Container[str]) -> str:
    """식이 괜찮으면 그대로 돌려주고, 모르는 글자나 이름이 하나라도 있으면 ValueError."""
    if not text or len(text) > MAX_LEN:
        raise ValueError("expression empty or too long")
    at = count = powers = 0
    while at < len(text):
        m = TOKEN.match(text, at)
        if not m:
            raise ValueError("character not allowed in expression")
        at = m.end()
        kind = m.lastgroup
        if not kind:
            continue
        count += 1
        word = m.group()
        if kind == "num" and len(word) > 18:
            raise ValueError("number too long")
        if kind == "name" and word not in names and word not in EXTRA and not re.fullmatch(r"[xe]+", word):
            raise ValueError("name not allowed in expression")
        powers += word in ("^", "**")
    if count > MAX_TOKENS or powers > MAX_POWERS:
        raise ValueError("expression too complex")
    return text
