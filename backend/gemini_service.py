"""Gemini API integration using google-genai Interactions API (Free-Tier friendly)."""
from __future__ import annotations

import base64
import copy
import hashlib
import io
import json
import os
import re
import time
from collections.abc import Iterator
from typing import Any, Literal, Optional

from google import genai
from pydantic import BaseModel, Field

from backend import math_speech, math_verify, rag, store
from backend.config import (
    DEFAULT_MODEL,
    EMBEDDING_MODEL,
    FALLBACK_MODEL,
    GEMINI_VOICE_IDS,
    TTS_CACHE_DIR,
    TTS_MODEL,
    ensure_dirs,
    load_settings,
)


# ---------------------------------------------------------------------------
# Pydantic Schemas for Structured Outputs (Option A, Option B, Style DNA)
# ---------------------------------------------------------------------------

class SympyCheckInput(BaseModel):
    lhs: str = Field(description="Left-hand side SymPy expression (e.g. '(x+1)^2')")
    rhs: str = Field(description="Right-hand side SymPy expression (e.g. 'x^2 + 2*x + 1')")


class MathVerification(BaseModel):
    core_concepts: list[str] = Field(description="Key mathematical concepts used.")
    rigorous_solution: str = Field(description="Concise rigorous mathematical derivation.")
    final_answer: str = Field(description="Verified final answer in clean Korean + LaTeX.")
    sympy_check: Optional[SympyCheckInput] = Field(
        default=None,
        description="Optional algebraic equality check if verifiable as lhs == rhs.",
    )


class AnalogyBlock(BaseModel):
    title: str = Field(description="Catchy title for the intuitive analogy.")
    metaphor: str = Field(description="Everyday/visual metaphor (like Mario jumping or waves).")
    translation_sentence: str = Field(description="One-sentence translation: '이 식의 정체는 ~입니다.'")


class TutorStep(BaseModel):
    step_number: int
    title: str = Field(description="Short step heading in Suchinam style.")
    narration_md: str = Field(description="Conversational Suchinam-style explanation with $LaTeX$.")
    key_formula_latex: str = Field(default="", description="Single key LaTeX formula (no $ wrapping).")
    callout: str = Field(default="", description="Short intuitive tip or watch-out note.")


class CommonTrap(BaseModel):
    title: str = Field(description="Name of the trap.")
    why_people_fail: str = Field(description="Why students naturally fall into this trap.")
    fix: str = Field(description="How to check and avoid it.")


class TutorResponse(BaseModel):
    math_verification: MathVerification
    hook: str = Field(description="Immediate Suchinam-style opening hook (no textbook greetings).")
    analogy: AnalogyBlock
    steps: list[TutorStep] = Field(description="3 to 5 clear intuitive steps.")
    common_trap: CommonTrap
    final_takeaway: str = Field(description="Punchy one-line intuition to remember forever.")
    interactive_widget_html: str = Field(
        description=(
            "Complete self-contained dark-theme HTML/CSS/SVG/Canvas+JS interactive math explorer "
            "with sliders or toggle buttons (no external CDN scripts, <= 120 lines)."
        )
    )
    suggested_followups: list[str] = Field(description="3 short natural follow-up questions in Korean.")


class StudioScene(BaseModel):
    scene_index: int
    phase: Literal["hook", "translation", "visual_step", "trap", "punchline"]
    title: str = Field(description="Scene heading displayed at top.")
    duration_sec: int = Field(description="Scene duration in seconds (5 to 14).")
    narration: str = Field(description="Spoken Korean narration in Suchinam's conversational cadence.")
    caption: str = Field(description="Short punchy subtitle/caption (max 45 chars).")
    formula_latex: str = Field(default="", description="LaTeX formula shown on screen (without $).")
    visual_type: Literal[
        "coordinate_plane",
        "unit_circle",
        "number_line",
        "geometry",
        "wave",
        "equation_cards",
        "bar_compare",
    ]
    visual_config: dict[str, Any] = Field(
        default_factory=dict,
        description="Structured config for the 60fps Canvas math animator.",
    )


class StudioStoryboard(BaseModel):
    video_title: str = Field(description="YouTube-style catchy Korean title.")
    hook_subtitle: str = Field(description="Short subtitle summarizing the core intuition.")
    final_answer: str = Field(description="Final answer or takeaway.")
    scenes: list[StudioScene] = Field(description="5 to 7 scenes telling a complete visual story.")
    manim_code: str = Field(
        description="Complete valid Manim Community Edition script (`from manim import *`, class `SuchinamExplainer(Scene)`)."
    )


class StyleDnaOutput(BaseModel):
    dna_markdown: str = Field(description="Comprehensive Markdown guide of Suchinam's teaching style.")
    persona: str
    tone: str
    hook_patterns: list[str]
    cadence_markers: list[str]
    analogy_strategy: str
    trap_strategy: str


# ---------------------------------------------------------------------------
# AhaBoard-Style Live Whiteboard Schemas
# ---------------------------------------------------------------------------

class BoardAction(BaseModel):
    type: Literal[
        "heading",
        "text",
        "sticky_note",
        "formula",
        "definition_box",
        "example_box",
        "trap_box",
        "highlight",
        "arrow",
        "circle_emphasis",
        "underline",
        "step_derivation",
        "unit_circle",
        "axes_curve",
        "number_line",
        "wave",
        "geometry",
        "bar_compare",
        "sketch_diagram",
        "annotation",
    ]
    x: float = Field(default=50, description="Virtual X coordinate (0..1280)")
    y: float = Field(default=105, description="Virtual Y coordinate (0..720)")
    w: float = Field(default=540, description="Virtual width")
    h: float = Field(default=260, description="Virtual height")
    color: Literal["ink", "blue", "red", "green", "yellow"] = "ink"
    text: str = Field(default="", description="Text/heading/sticky-note content")
    latex: str = Field(default="", description="Optional formula text")
    config_json: str = Field(
        default="{}",
        description="JSON object string of action-specific parameters (e.g. '{\"divisions\": 12, \"step_turns\": 5}').",
    )


class CheckInQuiz(BaseModel):
    question: str
    choices: list[str] = Field(description="2 to 4 short choices")
    correct_index: int
    feedback_right: str
    feedback_wrong: str


class WhiteboardBeat(BaseModel):
    beat_index: int
    phase: Literal["hook", "intuition", "draw", "check", "trap", "summary"]
    title: str
    duration_sec: int = Field(default=14, description="12 to 24 seconds matching detailed lecture narration")
    narration: str = Field(
        description="Rich 5 to 7 sentence Korean online-lecture (인강) explanation in Suchinam's warm, structured style."
    )
    caption: str = Field(description="Short punchy speech-bubble subtitle (<= 48 chars).")
    clear_board: bool = Field(
        default=False,
        description="True only when flipping to a fresh whiteboard page; false to keep accumulating ink!",
    )
    formula_latex: str = Field(default="", description="Pinned LaTeX formula badge (without $).")
    board_actions: list[BoardAction] = Field(description="1 to 3 incremental strokes drawn during this beat.")
    checkin_quiz: Optional[CheckInQuiz] = Field(default=None, description="Optional interactive mid-lesson check-in.")


class SummaryNotes(BaseModel):
    key_points: list[str]
    common_trap: str
    one_liner: str


class FinalQuizItem(BaseModel):
    question: str
    choices: list[str]
    correct_index: int
    explanation: str


class PlannedGraph(BaseModel):
    title: str = Field(description="Graph title")
    expr: str = Field(description="Primary Python/SymPy expression in x, e.g. 'x**2 - 4*x + 3'")
    expr2: str = Field(default="", description="Optional second expression in x for comparison/intersections")
    x_range: list[float] = Field(default_factory=lambda: [-4.0, 4.0])
    tangent_x: Optional[float] = Field(default=None, description="Optional x coordinate for tangent line")
    shade_from: Optional[float] = Field(default=None)
    shade_to: Optional[float] = Field(default=None)


class TeacherNotes(BaseModel):
    lesson_title: str
    subject_tag: str = Field(description="Short subject tag like '이차함수 · 미분' or '복소수 · 기하'")
    learning_objectives: list[str] = Field(description="2 to 4 concrete student takeaways.")
    core_intuition_metaphor: str = Field(description="Suchinam-style everyday/visual analogy.")
    rigorous_derivation_plan: str = Field(description="Verified step-by-step math outline.")
    worked_example_plan: str = Field(description="Concrete numeric example with verified exact solution.")
    common_misconceptions: list[str] = Field(description="2 to 3 traps students actually fall into.")
    chapter_roadmap: list[str] = Field(description="7 to 9 ordered Korean chapter titles.")
    planned_graphs: list[PlannedGraph] = Field(default_factory=list, description="0 to 2 SymPy-computable graphs.")
    socratic_checkin_idea: str = Field(description="Mid-lesson check-in question idea.")
    sympy_check: Optional[SympyCheckInput] = Field(default=None)


class WhiteboardLesson(BaseModel):
    lesson_title: str
    subject_tag: str = Field(description="Short subject tag like '복소수 · 기하' or '수열 · 논술'")
    mode: Literal["topic", "homework", "exam"] = "topic"
    hook_summary: str
    beats: list[WhiteboardBeat] = Field(
        description="7 to 9 thorough, structured online-lecture chapters across 2-3 clean board pages."
    )
    math_verification: MathVerification
    summary_notes: SummaryNotes
    final_quiz: list[FinalQuizItem] = Field(description="2 quick check questions.")
    manim_code: str = Field(description="Valid Manim CE script (`from manim import *`, `class SuchinamExplainer(Scene):`).")
    suggested_interrupts: list[str] = Field(description="3 natural '잠깐, 왜요?' follow-up questions.")


class InterruptResponse(BaseModel):
    reply_title: str
    narration: str
    caption: str
    insert_beats: list[WhiteboardBeat] = Field(description="1 to 2 new drawing beats added live onto the board.")


# ---------------------------------------------------------------------------
# Schema & Resilience Helpers
# ---------------------------------------------------------------------------

def _normalize_beats_config(beats: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Parse each BoardAction's config_json string into an object dict for the canvas renderer."""
    for beat in beats:
        for act in beat.get("board_actions", []):
            raw_cfg = act.pop("config_json", None)
            if isinstance(act.get("config"), dict):
                continue
            parsed_cfg: dict[str, Any] = {}
            if isinstance(raw_cfg, str) and raw_cfg.strip():
                try:
                    loaded = json.loads(raw_cfg)
                    if isinstance(loaded, dict):
                        parsed_cfg = loaded
                except Exception:
                    parsed_cfg = {}
            elif isinstance(raw_cfg, dict):
                parsed_cfg = raw_cfg
            act["config"] = parsed_cfg
    return beats


def _extract_json_text(raw: str) -> str:
    txt = (raw or "").strip()
    m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", txt, re.DOTALL)
    if m:
        return m.group(1)
    first = txt.find("{")
    last = txt.rfind("}")
    if first != -1 and last != -1 and last > first:
        return txt[first : last + 1]
    return txt


def _build_input(
    prompt: str,
    image_b64: str | None = None,
    image_mime: str | None = None,
    document_b64: str | None = None,
    document_mime: str | None = None,
) -> Any:
    if image_b64 or document_b64:
        blocks: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
        if image_b64:
            blocks.append(
                {
                    "type": "image",
                    "data": image_b64,
                    "mime_type": image_mime or "image/png",
                }
            )
        if document_b64:
            blocks.append(
                {
                    "type": "document",
                    "data": document_b64,
                    "mime_type": document_mime or "application/pdf",
                }
            )
        return blocks
    return prompt


_CLIENT_CACHE: dict[tuple[str, int, str | None], genai.Client] = {}


def _make_client(api_key: str, timeout_ms: int = 25000, api_version: str | None = None) -> genai.Client:
    key = (api_key, int(timeout_ms), api_version)
    cached = _CLIENT_CACHE.get(key)
    if cached is not None:
        return cached
    opts: dict[str, Any] = {"timeout": timeout_ms, "retry_options": {"attempts": 1}}
    if api_version:
        opts["api_version"] = api_version
    client = genai.Client(api_key=api_key, http_options=opts)
    _CLIENT_CACHE[key] = client
    return client


def _is_fallback_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return any(
        tok in msg
        for tok in (
            "429",
            "503",
            "resource_exhausted",
            "service_unavailable",
            "high demand",
            "unavailable",
            "quota",
            "rate limit",
            "rate_limit",
            "timed out",
            "timeout",
        )
    )


_MODEL_COOLDOWN_UNTIL: dict[str, float] = {}
_COOLDOWN_SEC = 90.0


def _call_structured(
    client: genai.Client,
    model: str,
    fallback_model: str,
    system_instruction: str,
    prompt: str,
    schema_cls: type[BaseModel],
    image_b64: str | None = None,
    image_mime: str | None = None,
    document_b64: str | None = None,
    document_mime: str | None = None,
    thinking_level: str | None = "medium",
) -> tuple[BaseModel, str, bool]:
    """Call Gemini Interactions API with structured output, cooldown circuit-breaker, and fast fallback."""
    json_schema = schema_cls.model_json_schema()
    payload_input = _build_input(
        prompt,
        image_b64=image_b64,
        image_mime=image_mime,
        document_b64=document_b64,
        document_mime=document_mime,
    )

    models_to_try = [model]
    if fallback_model and fallback_model != model:
        models_to_try.append(fallback_model)

    if len(models_to_try) > 1:
        now_m = time.monotonic()
        healthy = [m for m in models_to_try if _MODEL_COOLDOWN_UNTIL.get(m, 0.0) <= now_m]
        cooling = [m for m in models_to_try if m not in healthy]
        models_to_try = healthy + cooling

    last_err: Exception | None = None
    used_fallback = False

    for m_idx, current_model in enumerate(models_to_try):
        if current_model != model:
            used_fallback = True
        use_thinking = thinking_level if current_model in ("gemini-3.8-flash", "gemini-4-argon", "gemini-4-carbon") else None

        for attempt in range(2):
            try:
                kwargs: dict[str, Any] = {
                    "model": current_model,
                    "system_instruction": system_instruction,
                    "input": payload_input,
                    "response_format": {
                        "type": "text",
                        "mime_type": "application/json",
                        "schema": json_schema,
                    },
                    "store": False,
                }
                if use_thinking:
                    kwargs["generation_config"] = {"thinking_level": use_thinking}

                interaction = client.interactions.create(**kwargs)
                raw_text = interaction.output_text or ""
                cleaned = _extract_json_text(raw_text)
                parsed = schema_cls.model_validate_json(cleaned)
                _MODEL_COOLDOWN_UNTIL.pop(current_model, None)
                return parsed, current_model, used_fallback
            except Exception as exc:
                last_err = exc
                msg = str(exc).lower()
                # If thinking_level isn't supported on this model tier, drop it and retry immediately
                if "thinking" in msg and use_thinking is not None:
                    use_thinking = None
                    continue
                if _is_fallback_error(exc):
                    # Give ultra-fast flash-lite one quick retry before switching to slower/congested models
                    if current_model == FALLBACK_MODEL and attempt == 0:
                        time.sleep(0.35)
                        continue
                    _MODEL_COOLDOWN_UNTIL[current_model] = time.monotonic() + _COOLDOWN_SEC
                    if m_idx < len(models_to_try) - 1:
                        break
                    if attempt == 0:
                        time.sleep(0.8)
                        continue
                    break
                # Transient or validation glitch: retry once
                if attempt == 0:
                    time.sleep(0.8)
                    continue
                break

    raise RuntimeError(f"Gemini API 호출 실패: {last_err}")


class _IncrementalBeatsExtractor:
    """Incrementally extract completed beat JSON objects from a streamed WhiteboardLesson JSON."""

    def __init__(self) -> None:
        self.full_text_parts: list[str] = []
        self.emitted_beats: list[dict[str, Any]] = []
        self._stack: list[str] = []
        self._in_string = False
        self._escape = False
        self._cur_key_chars: list[str] = []
        self._recording_key = False
        self._expect_top_key = False
        self._saw_beats_key = False
        self._in_beats_array = False
        self._beats_finished = False
        self._capturing_beat = False
        self._beat_chars: list[str] = []

    @property
    def full_text(self) -> str:
        return "".join(self.full_text_parts)

    def feed(self, chunk: str) -> list[dict[str, Any]]:
        if not chunk:
            return []
        self.full_text_parts.append(chunk)
        newly_done: list[dict[str, Any]] = []

        for ch in chunk:
            if self._capturing_beat:
                self._beat_chars.append(ch)

            if self._in_string:
                if self._escape:
                    self._escape = False
                elif ch == "\\":
                    self._escape = True
                elif ch == '"':
                    self._in_string = False
                    if self._recording_key:
                        if "".join(self._cur_key_chars) == "beats":
                            self._saw_beats_key = True
                        self._recording_key = False
                        self._cur_key_chars = []
                elif self._recording_key and len(self._cur_key_chars) < 24:
                    self._cur_key_chars.append(ch)
                continue

            if ch == '"':
                self._in_string = True
                if (
                    not self._in_beats_array
                    and not self._beats_finished
                    and self._expect_top_key
                    and self._stack == ["{"]
                ):
                    self._recording_key = True
                    self._cur_key_chars = []
                continue

            if ch in (" ", "\t", "\r", "\n"):
                continue

            if self._in_beats_array:
                if ch == "{":
                    if self._stack == ["{", "["] and not self._capturing_beat:
                        self._capturing_beat = True
                        self._beat_chars = ["{"]
                    self._stack.append("{")
                elif ch == "[":
                    self._stack.append("[")
                elif ch == "}":
                    if self._stack and self._stack[-1] == "{":
                        self._stack.pop()
                    if self._capturing_beat and self._stack == ["{", "["]:
                        self._capturing_beat = False
                        raw_beat = "".join(self._beat_chars)
                        self._beat_chars = []
                        try:
                            beat_obj = json.loads(raw_beat)
                            _normalize_beats_config([beat_obj])
                            math_verify.enrich_beats_with_computed_math([beat_obj])
                            self.emitted_beats.append(beat_obj)
                            newly_done.append(beat_obj)
                        except Exception:
                            pass
                elif ch == "]":
                    if self._stack and self._stack[-1] == "[":
                        self._stack.pop()
                    if self._stack == ["{"]:
                        self._in_beats_array = False
                        self._beats_finished = True
                        self._expect_top_key = False
                continue

            # Top-level / non-beats JSON structural tracking
            if self._saw_beats_key:
                if ch == ":":
                    self._expect_top_key = False
                    continue
                if ch == "[" and self._stack == ["{"]:
                    self._stack.append("[")
                    self._in_beats_array = True
                    self._saw_beats_key = False
                    continue
                self._saw_beats_key = False

            if ch == "{":
                self._stack.append("{")
                if self._stack == ["{"]:
                    self._expect_top_key = True
            elif ch == "}":
                if self._stack and self._stack[-1] == "{":
                    self._stack.pop()
            elif ch == "[":
                self._stack.append("[")
            elif ch == "]":
                if self._stack and self._stack[-1] == "[":
                    self._stack.pop()
            elif ch == "," and self._stack == ["{"]:
                self._expect_top_key = True
            elif ch == ":" and self._stack == ["{"]:
                self._expect_top_key = False

        return newly_done


def _format_rag_context(refs: list[dict[str, Any]]) -> str:
    if not refs:
        return "(아직 동기화된 참고 영상이 없습니다. 기본 스타일 DNA만 따르세요.)"
    chunks: list[str] = []
    for i, r in enumerate(refs, 1):
        chunks.append(
            f"[참고 영상 {i}] 제목: {r['title']} ({r['video_type']})\n"
            f"대본 발췌: {r['excerpt']}"
        )
    return "\n\n".join(chunks)


def _try_query_embedding(client: genai.Client, text: str, emb_model: str) -> list[float] | None:
    try:
        if not store.get_all_embeddings():
            return None
        res = client.models.embed_content(model=emb_model, contents=text[:1500])
        if res.embeddings:
            return list(res.embeddings[0].values)
    except Exception:
        return None
    return None


# ---------------------------------------------------------------------------
# Public Service Functions
# ---------------------------------------------------------------------------

def test_api_key(api_key: str) -> dict[str, Any]:
    key = (api_key or "").strip()
    if not key:
        return {"ok": False, "message": "API 키가 비어 있습니다."}
    try:
        client = genai.Client(api_key=key)
        interaction = client.interactions.create(
            model=FALLBACK_MODEL,
            input="한국어로 '연결 성공'이라고만 답하세요.",
            store=False,
        )
        return {
            "ok": True,
            "model": FALLBACK_MODEL,
            "message": f"연결 확인 완료! ({interaction.output_text or 'OK'})",
        }
    except Exception as exc:
        return {"ok": False, "message": str(exc)}


def generate_tutor_response(
    question: str,
    image_b64: str | None = None,
    image_mime: str | None = None,
    history_summary: str = "",
    model_override: str | None = None,
) -> dict[str, Any]:
    settings = load_settings()
    api_key = settings["GEMINI_API_KEY"]
    if not api_key:
        raise ValueError("GEMINI_API_KEY가 설정되지 않았습니다. 우측 상단 [API 설정]에서 무료 키를 입력하거나 데모를 체험해 보세요.")

    client = _make_client(api_key)
    model = (model_override or settings["DEFAULT_MODEL"] or DEFAULT_MODEL).strip()
    fallback = settings["FALLBACK_MODEL"] or FALLBACK_MODEL

    q_emb = _try_query_embedding(client, question, settings["EMBEDDING_MODEL"])
    refs = rag.retrieve_references(question or "수학 문제 풀이", top_k=3, query_embedding=q_emb)
    style = store.get_style_profile()

    system_instruction = f"""당신은 유튜브 채널 '수치남 (@수치남-l3z)' 스타일의 천재적이면서도 친근한 수학 튜터입니다.
단순히 말투만 흉내 내지 말고, **수학적 엄밀함(100% 정확한 풀이)**을 먼저 확보한 뒤, 그 본질을 **수치남 특유의 직관적 비유·번역·함정 지적·시각적 감각**으로 풀어내세요.

=== 수치남 스타일 DNA ===
{style['dna_markdown']}

=== 필수 규칙 ===
1. `math_verification`에서 먼저 정확하게 개념과 풀이를 검증하세요. 대수적 항등식이나 방정식 검산이 가능하면 `sympy_check`에 Python SymPy 문법(`x**2`, `cos(theta)` 등)으로 `lhs`, `rhs`를 적으세요.
2. `hook`은 교과서적 인사("안녕하세요") 없이 바로 호기심/핵심을 찌르는 문장으로 시작하세요.
3. `analogy`에서는 수식이나 개념의 정체를 마리오 점프, 물결, 배율, 도형 회전 같은 직관적 이미지로 번역하세요.
4. `steps`는 3~5단계로, 실제 수치남 대본처럼 구어체(`~인데요`, `~거죠`, `자 한번 볼게요`)를 쓰고 수식은 `$...$` 또는 `$$...$$`로 깔끔히 표기하세요.
5. `common_trap`은 학생들이 가장 자연스럽게 빠지는 착각을 정확히 짚어주세요.
6. `interactive_widget_html`은 사용자가 직접 슬라이더나 버튼을 움직여 원리를 체감할 수 있는 **완전 독립형 HTML 문서**(`<!DOCTYPE html>...`)를 작성하세요.
   - 다크 배경(`#0b1020`), 밝은 텍스트(`#e2e8f0`), 포인트 컬러(`#38bdf8`, `#fbbf24`, `#fb7185`)
   - 외부 CDN/스크립트 금지 (순수 HTML+CSS+SVG/Canvas+JS만 사용), 높이 `300px` 내외에서 스크롤 없이 잘 보이게 작성, 문법 오류 절대 금지.
"""

    hist_block = f"=== 이전 대화 맥락 ===\n{history_summary}\n" if history_summary else ""
    q_text = question if question.strip() else "첨부한 수학 문제 이미지를 수치남 스타일로 알기 쉽게 풀이해 주세요."
    prompt = f"""=== 실제 수치남 영상 참고 발췌 (스타일 & 전개 참고) ===
{_format_rag_context(refs)}

{hist_block}=== 학생의 질문 ===
{q_text}
"""

    parsed, used_model, used_fallback = _call_structured(
        client=client,
        model=model,
        fallback_model=fallback,
        system_instruction=system_instruction,
        prompt=prompt,
        schema_cls=TutorResponse,
        image_b64=image_b64,
        image_mime=image_mime,
        thinking_level="medium",
    )

    result = parsed.model_dump()
    sympy_res = None
    if parsed.math_verification.sympy_check:
        sympy_res = math_verify.verify_equivalence(
            parsed.math_verification.sympy_check.lhs,
            parsed.math_verification.sympy_check.rhs,
        )

    result["sympy_result"] = sympy_res
    result["references"] = refs
    result["meta"] = {
        "model": used_model,
        "used_fallback": used_fallback,
        "is_demo": False,
    }
    return result


def generate_studio_storyboard(
    question: str = "",
    from_tutor_payload: dict[str, Any] | None = None,
    image_b64: str | None = None,
    image_mime: str | None = None,
    model_override: str | None = None,
) -> dict[str, Any]:
    settings = load_settings()
    api_key = settings["GEMINI_API_KEY"]
    if not api_key:
        raise ValueError("GEMINI_API_KEY가 설정되지 않았습니다. 우측 상단 [API 설정]에서 무료 키를 입력하거나 데모를 체험해 보세요.")

    client = _make_client(api_key)
    model = (model_override or settings["DEFAULT_MODEL"] or DEFAULT_MODEL).strip()
    fallback = settings["FALLBACK_MODEL"] or FALLBACK_MODEL

    search_text = question or (from_tutor_payload.get("hook", "") if from_tutor_payload else "")
    q_emb = _try_query_embedding(client, search_text, settings["EMBEDDING_MODEL"])
    refs = rag.retrieve_references(search_text or "수학 애니메이션 해설", top_k=3, query_embedding=q_emb)
    style = store.get_style_profile()

    system_instruction = f"""당신은 유튜브 채널 '수치남 (@수치남-l3z)' 스타일의 **수학 숏폼/슬라이드 영상 디렉터 겸 Manim 개발자**입니다.
질문(또는 기존 튜터 해설)을 받아 5~7개 장면(Scene)으로 구성된 **움직이는 수학 해설 스토리보드**와 **Manim CE Python 코드**를 JSON으로 생성하세요.

=== 수치남 스타일 DNA ===
{style['dna_markdown']}

=== visual_type & visual_config 규격 (HTML5 60fps 캔버스 애니메이터가 직접 그립니다!) ===
각 장면의 `visual_type`에 맞춰 `visual_config`를 아래 JSON 형식으로 채우세요:
1. `"unit_circle"`:
   `{{"divisions": 12, "step_turns": 5, "angle_deg": 30, "label_point": "cosθ + i sinθ", "accent": "#38bdf8", "show_mario_hops": true}}`
2. `"coordinate_plane"`:
   `{{"x_range": [-4, 4], "y_range": [-3, 5], "curves": [{{"expr": "x*x", "color": "#38bdf8", "label": "y=x^2"}}, {{"expr": "2*x-1", "color": "#fbbf24", "label": "접선"}}], "points": [{{"x": 1, "y": 1, "label": "(1,1)"}}], "tangent_x": 1}}`
   (주의: expr은 JavaScript Math 식 문법 예: `Math.sin(x)`, `x*x - 2*x`, `Math.exp(x)`, `Math.pow(2, x)` 사용!)
3. `"wave"`:
   `{{"freqs": [1, 2, 3], "amps": [1, 0.5, 0.3], "highlight_x": 0.5, "label_x": "Re(s)=1/2", "caption_tag": "공명 지점"}}`
4. `"number_line"`:
   `{{"min": 0, "max": 10, "points": [{{"value": 1, "label": "b1"}}, {{"value": 2, "label": "b2"}}, {{"value": 4, "label": "b4"}}], "arcs": [{{"from": 1, "to": 2, "label": "d"}}, {{"from": 2, "to": 4, "label": "2d"}}]}}`
5. `"geometry"`:
   `{{"shape": "triangle_circle" | "right_triangle" | "polygon", "labels": ["a", "b", "c"], "angle_deg": 60, "highlight": "핵심 각도/길이"}}`
6. `"bar_compare"`:
   `{{"items": [{{"label": "r = 2", "values": [1, 2, 4, 8], "color": "#38bdf8"}}, {{"label": "r = 1/2", "values": [8, 4, 2, 1], "color": "#fb7185"}}]}}`
7. `"equation_cards"`:
   `{{"cards": [{{"step": "핵심 식", "text": "a_(n+1) - a_n = r(a_n - a_(n-1))", "color": "#38bdf8"}}, {{"step": "번역", "text": "간격도 똑같이 r배!", "color": "#fbbf24"}}]}}`

=== Manim CE 코드 규칙 ===
- `from manim import *` 로 시작하고 `class SuchinamExplainer(Scene):` 를 정의하세요.
- `MathTex`, `Text`, `NumberPlane`, `Circle`, `Create`, `Write`, `FadeIn`, `Transform` 등 표준 Manim CE 문법만 사용하세요.
"""

    tutor_ctx = ""
    if from_tutor_payload:
        tutor_ctx = f"=== 기존 튜터 풀이 요약 ===\n{json.dumps({k: from_tutor_payload.get(k) for k in ('hook', 'analogy', 'steps', 'common_trap', 'final_takeaway', 'math_verification') if k in from_tutor_payload}, ensure_ascii=False)[:4500]}\n"

    prompt = f"""=== 실제 수치남 영상 참고 발췌 ===
{_format_rag_context(refs)}

{tutor_ctx}=== 주제 / 질문 ===
{question if question.strip() else "첨부한 문제 또는 위 풀이를 수치남 유튜브 쇼츠/해설 영상 스토리보드로 제작해 주세요."}
"""

    parsed, used_model, used_fallback = _call_structured(
        client=client,
        model=model,
        fallback_model=fallback,
        system_instruction=system_instruction,
        prompt=prompt,
        schema_cls=StudioStoryboard,
        image_b64=image_b64,
        image_mime=image_mime,
        thinking_level="medium",
    )

    result = parsed.model_dump()
    result["references"] = refs
    result["meta"] = {
        "model": used_model,
        "used_fallback": used_fallback,
        "is_demo": False,
    }
    return result


def _interaction_usage(interaction: Any) -> dict[str, int] | None:
    """목소리 호출의 토큰 수 (화이트보드 튜터의 API 비용 기록용). 못 읽으면 None."""
    u = getattr(interaction, "usage", None)
    if u is None:
        return None
    out: dict[str, int] = {}
    for k in ("total_input_tokens", "total_output_tokens", "total_thought_tokens", "total_cached_tokens"):
        try:
            v = u.get(k) if isinstance(u, dict) else getattr(u, k, None)
            out[k] = int(v) if isinstance(v, (int, float)) else 0
        except Exception:
            out[k] = 0
    return out if any(out.values()) else None


def generate_scene_tts(text: str, voice: str = "Leda", lang: str = "") -> dict[str, Any]:  # lang: 한국어가 아니면 그 언어의 영어 이름
    """Generate expressive Korean narration audio via Gemini 3.8 Flash TTS with MP3 compression & disk cache."""
    ensure_dirs()
    spoken = str(text or "").strip() if lang else (math_speech.math_to_korean_speech(text) or str(text or "").strip())
    if not spoken:
        raise ValueError("음성으로 변환할 대사가 비어 있습니다.")

    chosen_voice = voice if voice in GEMINI_VOICE_IDS else "Leda"
    safe_voice = re.sub(r"[^A-Za-z0-9_-]", "", chosen_voice) or "Leda"
    digest = hashlib.sha256(f"v3:gemini:{lang}{safe_voice}:{spoken}".encode("utf-8")).hexdigest()[:24]
    mp3_cache = TTS_CACHE_DIR / f"gemini_{safe_voice}_{digest}.mp3"
    wav_cache = TTS_CACHE_DIR / f"gemini_{safe_voice}_{digest}.wav"

    if mp3_cache.exists() and mp3_cache.stat().st_size > 128:
        mp3_bytes = mp3_cache.read_bytes()
        return {
            "audio_base64": base64.b64encode(mp3_bytes).decode("ascii"),
            "mime_type": "audio/mpeg",
            "provider": "gemini",
            "model": TTS_MODEL,
            "voice": chosen_voice,
            "cached": True,
        }
    if wav_cache.exists() and wav_cache.stat().st_size > 44:
        wav_bytes = wav_cache.read_bytes()
        return {
            "audio_base64": base64.b64encode(wav_bytes).decode("ascii"),
            "mime_type": "audio/wav",
            "provider": "gemini",
            "model": TTS_MODEL,
            "voice": chosen_voice,
            "cached": True,
        }

    settings = load_settings()
    api_key = settings["GEMINI_API_KEY"]
    if not api_key:
        raise ValueError("GEMINI_API_KEY가 설정되지 않았습니다.")

    client = _make_client(api_key, timeout_ms=30000, api_version="v1beta")
    tts_model = settings["TTS_MODEL"] or TTS_MODEL
    interaction = client.interactions.create(
        model=tts_model,
        input=[
            {
                "type": "user_input",
                "content": [
                    {
                        "type": "text",
                        "text": spoken,
                        "annotations": [
                            {
                                "type": "speech_metadata",
                                "style": f"warm, expressive, witty {lang or 'Korean'} math lecturer explaining live at a whiteboard with natural pauses and emphasis on key points",
                            }
                        ],
                    }
                ],
            }
        ],
        response_format={"type": "audio"},
        generation_config={"speech_config": [{"voice": chosen_voice}]},
        store=False,
    )
    if not interaction.output_audio or not interaction.output_audio.data:
        raise RuntimeError("TTS 오디오 데이터가 반환되지 않았습니다.")

    raw_b64 = interaction.output_audio.data
    out_mime = interaction.output_audio.mime_type or "audio/wav"
    usage = _interaction_usage(interaction)
    audio_bytes = base64.b64decode(raw_b64)
    cache_path = wav_cache

    if "wav" in out_mime.lower():
        try:
            import soundfile as sf

            data, sr = sf.read(io.BytesIO(audio_bytes))
            mp3_buf = io.BytesIO()
            sf.write(mp3_buf, data, sr, format="MP3")
            mp3_bytes = mp3_buf.getvalue()
            if len(mp3_bytes) > 128:
                audio_bytes = mp3_bytes
                raw_b64 = base64.b64encode(mp3_bytes).decode("ascii")
                out_mime = "audio/mpeg"
                cache_path = mp3_cache
        except Exception:
            pass

    try:
        tmp_path = TTS_CACHE_DIR / f".tmp_{cache_path.name}"
        tmp_path.write_bytes(audio_bytes)
        os.replace(tmp_path, cache_path)
    except Exception:
        pass

    return {
        "audio_base64": raw_b64,
        "mime_type": out_mime,
        "provider": "gemini",
        "model": tts_model,
        "voice": chosen_voice,
        "cached": False,
        "usage": usage,
    }


def generate_gemini_voice_sample(voice: str = "Leda") -> bytes:
    """Generate and cache a brief Korean math greeting WAV sample for an allowed Gemini voice."""
    if voice not in GEMINI_VOICE_IDS:
        raise ValueError(f"지원되지 않는 Gemini 음성입니다: {voice}")
    sample_text = "안녕하세요! 수치남 AI 강사입니다. 포물선 $y = x^2$ 와 직선 $y = 2x + 3$ 의 교점도 쉽게 설명해 드릴게요."
    return generate_gemini_voice_sample_with_usage(voice)[0]


def generate_gemini_voice_sample_with_usage(voice: str = "Leda") -> tuple[bytes, dict[str, Any] | None, str]:
    """미리듣기 소리 + (새로 만들었으면) 토큰 수와 모델 이름. 저장해 둔 소리면 토큰은 None."""
    if voice not in GEMINI_VOICE_IDS:
        raise ValueError(f"지원되지 않는 Gemini 음성입니다: {voice}")
    sample_text = "안녕하세요! 수치남 AI 강사입니다. 포물선 $y = x^2$ 와 직선 $y = 2x + 3$ 의 교점도 쉽게 설명해 드릴게요."
    res = generate_scene_tts(sample_text, voice=voice)
    return base64.b64decode(res["audio_base64"]), res.get("usage"), str(res.get("model") or "")


def synthesize_style_dna(max_videos: int = 12) -> dict[str, Any]:
    """Analyze synced @수치남-l3z transcripts with Gemini to refresh Style DNA."""
    settings = load_settings()
    api_key = settings["GEMINI_API_KEY"]
    if not api_key:
        raise ValueError("GEMINI_API_KEY가 필요합니다.")

    videos = [v for v in store.list_videos() if len(v.get("transcript_clean", "")) > 80][:max_videos]
    if not videos:
        raise ValueError("분석할 자막 데이터가 없습니다. 먼저 채널 영상을 동기화해 주세요.")

    excerpts = []
    for v in videos:
        excerpts.append(f"[{v['video_type']}] {v['title']}\n{v['transcript_clean'][:1000]}")

    client = _make_client(api_key)
    prompt = (
        "아래는 유튜브 채널 '수치남 (@수치남-l3z)'의 실제 영상 자막들입니다.\n"
        "이 크리에이터만의 오프닝 훅, 직관적 비유 전략, 구어체 말투/어미, 함정 짚기 방식, 결론 패턴을 정밀 분석해 "
        "AI 수학 튜터가 그대로 재현할 수 있는 스타일 DNA를 추출하세요.\n\n"
        + "\n\n---\n\n".join(excerpts)
    )
    parsed, used_model, _ = _call_structured(
        client=client,
        model=settings["DEFAULT_MODEL"] or DEFAULT_MODEL,
        fallback_model=settings["FALLBACK_MODEL"] or FALLBACK_MODEL,
        system_instruction="You are an expert pedagogy and creator-voice analyst. Output crisp Korean analysis.",
        prompt=prompt,
        schema_cls=StyleDnaOutput,
        thinking_level="low",
    )

    dna_json = {
        "persona": parsed.persona,
        "tone": parsed.tone,
        "hook_patterns": parsed.hook_patterns,
        "cadence_markers": parsed.cadence_markers,
        "analogy_strategy": parsed.analogy_strategy,
        "trap_strategy": parsed.trap_strategy,
    }
    updated = store.update_style_profile(parsed.dna_markdown, dna_json=dna_json, video_count=len(videos))
    updated["model"] = used_model
    return updated


def build_embeddings_index(max_items: int = 30) -> dict[str, Any]:
    """Embed synced videos with gemini-embedding-2 for semantic RAG."""
    settings = load_settings()
    api_key = settings["GEMINI_API_KEY"]
    if not api_key:
        raise ValueError("GEMINI_API_KEY가 필요합니다.")

    client = _make_client(api_key)
    emb_model = settings["EMBEDDING_MODEL"] or EMBEDDING_MODEL
    videos = store.list_videos()[:max_items]
    existing = store.get_all_embeddings()

    built = 0
    for v in videos:
        if v["video_id"] in existing:
            continue
        text = f"{v['title']}\n{v['description'][:400]}\n{v['transcript_clean'][:1800]}"
        res = client.models.embed_content(model=emb_model, contents=text)
        if res.embeddings:
            store.upsert_embedding(v["video_id"], emb_model, list(res.embeddings[0].values))
            built += 1
        time.sleep(0.2)

    return {"built": built, "total_embeddings": len(store.get_all_embeddings()), "model": emb_model}


# ---------------------------------------------------------------------------
# AhaBoard-Style Live Whiteboard Lesson & Interruption
# ---------------------------------------------------------------------------

def _mode_instruction(mode: str) -> str:
    if mode == "homework":
        return (
            "현재 모드는 **문제 풀이 (Homework)** 입니다. 첫 비트에서 곧바로 최종 정답을 스포일러하지 말고, "
            "수치남처럼 문제 조건을 그림으로 번역한 뒤 중간 `checkin_quiz`로 학생이 한 번 스스로 생각하게 유도하고 마지막에 답을 확정하세요."
        )
    if mode == "exam":
        return (
            "현재 모드는 **시험 대비 (Exam Prep)** 입니다. 출제자의 의도와 수험생이 가장 자연스럽게 빠지는 함정(trap)을 "
            "칠판 빨간 펜으로 강하게 강조하고, 실전 체크리스트와 함정 회피 퀴즈를 포함하세요."
        )
    return (
        "현재 모드는 **개념 탐구 (Topic)** 입니다. 딱딱한 정의 대신 '왜 이런 개념이 나왔는지, 정체가 뭔지'를 "
        "마리오 점프·파동·도형 움직임 같은 직관적 비유로 먼저 번역한 뒤 수식을 얹어 설명하세요."
    )


WHITEBOARD_COORDS_GUIDE = """=== AhaBoard 오픈 캔버스 전자칠판 좌표계 (1280 × 720) ===
- 전체 칠판은 답답한 회색 카드가 아니라 **탁 트인 크림 도트 칠판 (가로 0..1280, 세로 0..720)** 입니다. 여백을 넉넉히 남기고 한 비트당 1~3개 핵심 요소만 **한 획씩 점진적으로** 그리세요!
- 시맨틱 색상 계층(필수):
  * `ink`: 기본 판서 글씨·좌표축·바닥/테이블 구조선·핵심 결론
  * `blue`: 대상 A · 1번 함수식 · 정의
  * `red`: 비교 대상 B · 힘/위험 화살표 · 오개념 취소(`cross_x`) · 시험 함정
  * `green`: 교점 동그라미·검증된 단계·완료 체크(`✓`)
  * `yellow`: 제목/핵심 한 줄 뒤 노란 형광펜(`highlight`) 스와이프
- 레이아웃 영역을 분리해 겹침 없이 배치하세요:
  * **상단 제목 띠:** `x: 40..1240, y: 24..86` (`heading`, `highlight`)
  * **좌측 정밀 그래픽 & 도식 영역:** `x: 40..610, y: 105..670` (`sketch_diagram`, `axes_curve`, `unit_circle`, `number_line`, `wave`, `geometry`, `bar_compare`)
  * **우측 오픈 판서 & 유도 영역:** `x: 645..1240, y: 105..670` (`definition_box`, `formula`, `step_derivation`, `example_box`, `trap_box`, `text`, `sticky_note`, `annotation`)
- `clear_board: false`인 동안에는 이전 비트 판서가 칠판 위에 누적됩니다. 보통 3페이지(`clear_board: true` 2회)로 Page 1(도입·그래프 직관) → Page 2(원리·유도·예제) → Page 3(함정·퀴즈·총정리)로 구성하세요.
- 모든 텍스트/수식 안에서는 `$...$` LaTeX를 사용하고, `formula.latex`에는 `$` 없이 순수 LaTeX만 적으세요.
- `board_actions` type별 권장 `config_json` (JSON 문자열로 작성):
  1) `heading`: `x: 48, y: 54, w: 720, h: 40, color: "ink"|"blue", text: "단원 제목", config_json: "{}"`
  2) `highlight`: `x: 42, y: 30, w: 560, h: 36, color: "yellow", text: "", config_json: "{}"`
  3) `text`: `x: 645, y: 115, w: 580, h: 70, color: "ink"|"blue"|"red"|"green", text: "요점 설명 ($수식$)", config_json: "{}"`
  4) `definition_box`: `x: 645, y: 110, w: 590, h: 175, color: "blue", text: "정의 제목", latex: "z = r(\\cos\\theta + i\\sin\\theta)", config_json: "{\"body\": \"반지름 $r$과 각도 $\\\\theta$로 위치를 정합니다.\"}"`
  5) `example_box`: `x: 45, y: 110, w: 560, h: 210, color: "green", text: "대표 예제", latex: "f(x) = x^2 - 4x + 3", config_json: "{\"body\": \"꼭짓점과 $x$축 교점을 구해보자.\"}"`
  6) `trap_box`: `x: 645, y: 110, w: 590, h: 185, color: "red", text: "출제자 함정 주의!", latex: "a \\neq 0,\\ r > 0", config_json: "{\"body\": \"양수 공비는 $r>1$뿐 아니라 $0<r<1$도 확인!\"}"`
  7) `formula`: `x: 645, y: 305, w: 590, h: 95, color: "blue", latex: "z^k = \\cos(k\\theta)+i\\sin(k\\theta)", text: "핵심 공식", config_json: "{}"`
  8) `step_derivation`: `x: 645, y: 315, w: 590, h: 310, color: "blue"|"ink", text: "단계별 유도 과정", config_json: "{\"lines\": [\"1) 시작: ...\", \"2) 정리: ...\", \"3) 결론: ...\"]}"`
  9) `sticky_note`: `x: 645, y: 495, w: 590, h: 155, color: "yellow", text: "핵심 암기 한 줄", config_json: "{}"`
  10) `arrow`: `x: 595, y: 280, color: "red"|"blue", text: "핵심 연결", config_json: "{\"x2\": 648, \"y2\": 280}"`
  11) `circle_emphasis`: `x: 640, y: 300, w: 600, h: 105, color: "red"|"green", text: "", config_json: "{}"`
  12) `underline`: `x: 645, y: 405, w: 480, h: 18, color: "red"|"yellow", text: "", config_json: "{}"`
  13) `unit_circle`: `x: 50, y: 115, w: 540, h: 520, color: "blue", config_json: "{\"divisions\": 12, \"step_turns\": 5, \"angle_deg\": 30, \"show_mario_hops\": true, \"label\": \"단위원 위 점프\"}"`
  14) `axes_curve`: `x: 50, y: 115, w: 550, h: 510, color: "blue", config_json: "{\"x_range\": [-3, 4], \"curves\": [{\"expr\": \"x**2\", \"color\": \"blue\", \"label\": \"y = x²\"}, {\"expr\": \"2*x + 3\", \"color\": \"purple\", \"label\": \"y = 2x + 3\"}]}"`
      *(두 곡선을 함께 넣으면 SymPy가 교점을 자동 계산해 초록 손글씨 동그라미로 강조해 줍니다! `tangent_at`, `shade_between`도 선택적으로 지원)*
  15) `number_line`: `x: 50, y: 210, w: 550, h: 260, color: "blue", config_json: "{\"min\": 0, \"max\": 8, \"points\": [{\"value\": 1, \"label\": \"b₁\"}], \"arcs\": [{\"from\": 1, \"to\": 2, \"label\": \"d\"}]}"`
  16) `wave`: `x: 50, y: 130, w: 550, h: 460, color: "blue", config_json: "{\"freqs\": [1, 2, 3], \"amps\": [1, 0.5, 0.3], \"highlight_x\": 0.5, \"label_x\": \"Re(s)=1/2\"}"`
  17) `geometry`: `x: 55, y: 120, w: 530, h: 490, color: "blue", config_json: "{\"shape\": \"triangle_circle\", \"labels\": [\"A\", \"B\", \"C\"]}"`
  18) `bar_compare`: `x: 50, y: 140, w: 550, h: 420, color: "blue", config_json: "{\"items\": [{\"label\": \"r=2 (증가)\", \"values\": [12], \"color\": \"green\"}]}"`
  19) `sketch_diagram`: 물리·운동·도형 직관을 자유롭게 그리는 손스케치 SVG (내부 로컬 좌표 `0..600 × 0..520` 사용!). `config_json`에 `"elements"` 배열 지정:
      - `{"kind": "line", "x1": 90, "y1": 140, "x2": 220, "y2": 140, "color": "ink", "width": 3}`
      - `{"kind": "dashed_path", "d": "M 180 140 Q 280 140 370 400", "color": "red", "width": 3, "moving_dot": {"r": 11, "fill": "#FECCCC", "stroke": "#C73C3C"}}`
      - `{"kind": "curve", "d": "M 100 320 Q 250 120 420 320", "color": "blue", "width": 3}`
      - `{"kind": "arrow", "x1": 240, "y1": 200, "x2": 240, "y2": 320, "color": "ink", "width": 4.2, "label": "중력 (gravity)"}`
      - `{"kind": "double_arrow", "x1": 70, "y1": 145, "x2": 70, "y2": 395, "color": "muted", "label": "같은 높이", "rotate": -90}`
      - `{"kind": "circle", "cx": 240, "cy": 200, "r": 22, "color": "red", "fill": "#FECCCC", "label": "B"}`
      - `{"kind": "rect", "x": 120, "y": 140, "w": 80, "h": 260, "color": "ink", "fill": "none"}`
      - `{"kind": "cross_x", "cx": 320, "cy": 200, "size": 16, "color": "red", "label": "앞으로 미는 힘 없음!"}`
      - `{"kind": "checkmark", "x": 210, "y": 445, "color": "green", "label": "동시에 도착!"}`
      - `{"kind": "label", "x": 165, "y": 100, "color": "blue", "text": "A: 자유낙하", "size": 21}`
  20) `annotation`: 강조 마크 `x: 645, y: 615, w: 420, h: 48, color: "green"|"red", config_json: "{\"mark\": \"check\"|\"cross_x\"|\"circle_hand\", \"label\": \"교점 2개 확정 ✓\"}"`
"""


def _compute_planned_graphs(notes: TeacherNotes) -> tuple[list[dict[str, Any]], str]:
    """Compute SymPy exact coordinates/roots/extrema/tangents/areas from Stage 1 planned graphs."""
    computed_previews: list[dict[str, Any]] = []
    lines: list[str] = []

    for g in (notes.planned_graphs or [])[:2]:
        curves = [{"expr": g.expr, "color": "#38bdf8", "label": g.title or g.expr}]
        if g.expr2 and g.expr2.strip():
            curves.append({"expr": g.expr2.strip(), "color": "#34d399", "label": g.expr2.strip()})
        cfg: dict[str, Any] = {
            "x_range": g.x_range if len(g.x_range) == 2 else [-4.0, 4.0],
            "curves": curves,
        }
        if g.tangent_x is not None:
            cfg["tangent_at"] = {"x": float(g.tangent_x), "curve_index": 0}
        if g.shade_from is not None and g.shade_to is not None:
            cfg["shade_between"] = {"from": float(g.shade_from), "to": float(g.shade_to), "curve_index": 0}

        res = math_verify.compute_axes_curve_data(cfg)
        if not res.get("computed_by_sympy"):
            continue

        pts_summary = [f"{p.get('label', '')}" for p in (res.get("points") or []) if p.get("label")]
        tan_info = res.get("computed_tangent")
        shade_info = res.get("computed_shade")
        summary_entry = {
            "title": g.title,
            "expr": g.expr,
            "y_range": res.get("y_range"),
            "key_points": pts_summary[:8],
            "tangent": tan_info.get("label") if isinstance(tan_info, dict) else "",
            "integral": shade_info.get("label") if isinstance(shade_info, dict) else "",
        }
        computed_previews.append(summary_entry)
        detail = f"- 그래프 '{g.title}' (`{g.expr}`, y_range={res.get('y_range')}): " + ", ".join(pts_summary[:6])
        if summary_entry["tangent"]:
            detail += f", {summary_entry['tangent']}"
        if summary_entry["integral"]:
            detail += f", {summary_entry['integral']}"
        lines.append(detail)

    return computed_previews, "\n".join(lines)


def generate_teacher_notes(
    client: genai.Client,
    question: str,
    mode: str,
    model: str,
    fallback: str,
    style_dna: str,
    refs: list[dict[str, Any]],
    image_b64: str | None = None,
    image_mime: str | None = None,
    document_b64: str | None = None,
    document_mime: str | None = None,
    source_context: str = "",
) -> tuple[TeacherNotes, dict[str, Any] | None, list[dict[str, Any]], str, str, bool]:
    """Stage 1: Write private pedagogical Teacher's Notes & verify math/graphs with SymPy."""
    sys_prompt = f"""당신은 1타 수학 인강 강사(수치남 스타일)의 **수업 설계 조교(Private Teacher's Notes Architect)** 입니다.
학생에게 설명을 시작하기 전에 먼저 교사만 보는 내실 있는 **강의 지도안(Teacher's Notes)**을 설계하세요.

=== 수치남 스타일 DNA ===
{style_dna}

=== 수업 모드 지침 ===
{_mode_instruction(mode)}

=== 설계 규칙 ===
1. 개념의 직관적 비유, 엄밀한 유도 흐름, 실제 숫자가 들어간 대표 예제(풀이·정답 검증 완료), 학생이 흔히 빠지는 함정 2~3가지를 먼저 정확히 잡으세요.
2. `chapter_roadmap`은 7~9개 인강 챕터 제목(도입 → 정의 → 그래프 직관 → 단계별 유도 → 대표 예제 → 출제자 함정 → 확인 퀴즈 → 총정리)을 순서대로 적으세요.
3. 함수/그래프 설명이 어울리면 `planned_graphs`에 Python/SymPy 표현식(`x**2 - 4*x + 3`, `sin(x)` 등)으로 적어 정확한 좌표·교점·접선을 미리 계산하게 하세요.
4. 가능하면 `sympy_check`에 항등식/방정식 검산 식(`lhs`, `rhs`)을 채우세요.
"""

    src_block = f"\n=== 업로드 문서 / 링크 본문 발췌 ===\n{source_context[:9000]}\n" if source_context else ""
    prompt = f"""=== 실제 수치남 영상 참고 발췌 ===
{_format_rag_context(refs)}
{src_block}
=== 학생 요청 (모드: {mode}) ===
{question if question.strip() else "첨부된 문제 이미지/문서/링크 자료를 바탕으로 1타 인강 개념 및 풀이 수업을 설계하세요."}
"""

    notes, used_model, used_fallback = _call_structured(
        client=client,
        model=model,
        fallback_model=fallback,
        system_instruction=sys_prompt,
        prompt=prompt,
        schema_cls=TeacherNotes,
        image_b64=image_b64,
        image_mime=image_mime,
        document_b64=document_b64,
        document_mime=document_mime,
        thinking_level="low",
    )

    sympy_res = None
    if notes.sympy_check:
        sympy_res = math_verify.verify_equivalence(notes.sympy_check.lhs, notes.sympy_check.rhs)

    computed_previews, graph_ctx = _compute_planned_graphs(notes)
    sympy_line = f"- SymPy 기호 검산 결과: {sympy_res}" if sympy_res else ""
    graph_line = f"- SymPy 계산 그래프 정확 좌표:\n{graph_ctx}" if graph_ctx else ""
    teacher_ctx = f"""=== 1단계 비공개 교사 노트 (SymPy 검산 & 좌표 계산 완료) ===
- 강의 제목: {notes.lesson_title} ({notes.subject_tag})
- 핵심 직관 비유: {notes.core_intuition_metaphor}
- 학습 목표: {' / '.join(notes.learning_objectives)}
- 엄밀 유도 계획: {notes.rigorous_derivation_plan}
- 대표 예제 계획: {notes.worked_example_plan}
- 주요 오개념/함정: {' / '.join(notes.common_misconceptions)}
- 확인 퀴즈 아이디어: {notes.socratic_checkin_idea}
- 권장 챕터 순서: {' -> '.join(notes.chapter_roadmap)}
{sympy_line}
{graph_line}
"""
    return notes, sympy_res, computed_previews, teacher_ctx, used_model, used_fallback


def stream_whiteboard_lesson(
    question: str,
    mode: str = "topic",
    image_b64: str | None = None,
    image_mime: str | None = None,
    document_b64: str | None = None,
    document_mime: str | None = None,
    source_context: str = "",
    source_label: str = "",
    model_override: str | None = None,
) -> Iterator[dict[str, Any]]:
    """2-Stage AhaBoard Pipeline: Teacher's Notes + SymPy Graph Math -> Streaming Beats."""
    settings = load_settings()
    api_key = settings["GEMINI_API_KEY"]
    if not api_key:
        raise ValueError("GEMINI_API_KEY가 설정되지 않았습니다. 우측 상단 [API 설정]에서 무료 키를 입력하거나 홈의 데모 수업을 클릭해 보세요.")

    model = (model_override or settings["DEFAULT_MODEL"] or DEFAULT_MODEL).strip()
    fallback = settings["FALLBACK_MODEL"] or FALLBACK_MODEL

    stage1_client = _make_client(api_key, timeout_ms=38000)
    rag_query = (question or source_label or "수학 칠판 해설")[:300]
    q_emb = _try_query_embedding(stage1_client, rag_query, settings["EMBEDDING_MODEL"])
    refs = rag.retrieve_references(rag_query, top_k=3, query_embedding=q_emb)
    style = store.get_style_profile()

    yield {"event": "status", "stage": "notes", "message": "1/3 교사 설계 노트(Teacher's Notes) 작성 중..."}

    notes, sympy_res, computed_previews, teacher_ctx, s1_model, s1_fallback = generate_teacher_notes(
        client=stage1_client,
        question=question,
        mode=mode or "topic",
        model=model,
        fallback=fallback,
        style_dna=style["dna_markdown"],
        refs=refs,
        image_b64=image_b64,
        image_mime=image_mime,
        document_b64=document_b64,
        document_mime=document_mime,
        source_context=source_context,
    )

    yield {"event": "status", "stage": "sympy", "message": "2/3 SymPy 수식 검산 및 그래프 좌표 계산 완료!"}
    yield {
        "event": "plan",
        "lesson_title": notes.lesson_title,
        "subject_tag": notes.subject_tag,
        "mode": mode or "topic",
        "chapter_roadmap": notes.chapter_roadmap,
        "teacher_notes": notes.model_dump(),
        "sympy_result": sympy_res,
        "computed_graphs_preview": computed_previews,
        "references": refs,
        "source_label": source_label,
    }

    yield {"event": "status", "stage": "beats", "message": "3/3 챕터 1 전자칠판 판서 생성 중..."}

    system_instruction = f"""당신은 전자칠판 위에서 **한국 1타 인강 강사처럼 짜임새 있고 깊고 자세하게 개념을 가르치는 '수치남 (@수치남-l3z)' 스타일 수학 강사**입니다.
아래 1단계 교사 설계 노트와 SymPy 정확 계산 결과를 바탕으로, **7~9개 챕터로 구성된 깊이 있는 전자칠판 개념 강의** JSON을 생성하세요.

=== 수치남 스타일 DNA ===
{style['dna_markdown']}

{teacher_ctx}

=== 말투·분량·수식 규칙 (필수!) ===
1. 각 챕터(`beat`)의 `narration`은 반드시 **풍부하고 자상하면서도 텐션 있는 구어체 인강 멘트 5~7문장(약 240~420자)** 으로 길고 자세하게 작성하세요. 칠판의 위치("자, 왼쪽 그래프를 보세요", "오른쪽 정의 박스를 봅시다")와 SymPy가 계산해 둔 정확한 좌표/기울기/넓이를 그대로 인용해 설명하세요.
2. `duration_sec`은 각 비트의 설명 길이에 맞춰 `12`~`22`초로 설정하세요.
3. 모든 수식은 사람이 쓰는 진짜 수학 기호로 보이도록 `formula.latex`에는 순수 LaTeX를, `text`·`lines`·`summary_notes` 안의 수식에는 `$...$`를 정확히 쓰세요.

=== 수업 모드 지침 ===
{_mode_instruction(mode)}

{WHITEBOARD_COORDS_GUIDE}
"""

    src_block = f"\n=== 참고 자료 원문 발췌 ({source_label}) ===\n{source_context[:6000]}\n" if source_context else ""
    prompt = f"""=== 실제 수치남 영상 참고 발췌 ===
{_format_rag_context(refs)}
{src_block}
=== 학생의 요청 (모드: {mode}) ===
{question if question.strip() else "첨부한 문제 이미지/문서/링크 자료를 칠판에 그려가며 수치남 스타일로 설명해 주세요."}
"""

    stage2_client = _make_client(api_key, timeout_ms=75000)
    json_schema = WhiteboardLesson.model_json_schema()
    payload_input = _build_input(
        prompt,
        image_b64=image_b64,
        image_mime=image_mime,
        document_b64=document_b64,
        document_mime=document_mime,
    )

    preferred_model = s1_model if s1_fallback else model
    models_to_try = [preferred_model]
    if fallback and fallback != preferred_model:
        models_to_try.append(fallback)

    used_model = preferred_model
    used_fallback = s1_fallback
    extractor: _IncrementalBeatsExtractor | None = None
    last_err: Exception | None = None

    for m_idx, cur_model in enumerate(models_to_try):
        if m_idx > 0:
            used_fallback = True
        used_model = cur_model
        use_thinking: str | None = (
            "low" if cur_model in ("gemini-3.8-flash", "gemini-4-argon", "gemini-4-carbon") else None
        )

        for attempt in range(2):
            cur_extractor = _IncrementalBeatsExtractor()
            try:
                kwargs: dict[str, Any] = {
                    "model": cur_model,
                    "system_instruction": system_instruction,
                    "input": payload_input,
                    "response_format": {
                        "type": "text",
                        "mime_type": "application/json",
                        "schema": json_schema,
                    },
                    "store": False,
                    "stream": True,
                }
                if use_thinking:
                    kwargs["generation_config"] = {"thinking_level": use_thinking}

                stream = stage2_client.interactions.create(**kwargs)
                for ev in stream:
                    ev_type = getattr(ev, "event_type", "")
                    if ev_type == "step.delta":
                        delta = getattr(ev, "delta", None)
                        if getattr(delta, "type", None) == "text" and getattr(delta, "text", None):
                            done_beats = cur_extractor.feed(delta.text)
                            for b in done_beats:
                                yield {
                                    "event": "beat",
                                    "beat_index": len(cur_extractor.emitted_beats) - 1,
                                    "beat": b,
                                }
                    elif ev_type == "error":
                        err_obj = getattr(ev, "error", None)
                        raise RuntimeError(str(err_obj or "Gemini streaming error"))

                extractor = cur_extractor
                last_err = None
                break
            except Exception as exc:
                last_err = exc
                msg = str(exc).lower()
                if cur_extractor.emitted_beats:
                    # Keep what already streamed cleanly rather than restarting/duplicating beats
                    extractor = cur_extractor
                    last_err = None
                    break
                if "thinking" in msg and use_thinking is not None:
                    use_thinking = None
                    continue
                if _is_fallback_error(exc) and m_idx < len(models_to_try) - 1:
                    break
                if attempt == 0:
                    time.sleep(0.8)
                    continue
                break

        if extractor is not None and last_err is None:
            break

    if extractor is None:
        raise RuntimeError(f"Gemini 스트리밍 강의 생성 실패: {last_err}")

    result: dict[str, Any] | None = None
    try:
        parsed = WhiteboardLesson.model_validate_json(_extract_json_text(extractor.full_text))
        result = parsed.model_dump()
        result["beats"] = _normalize_beats_config(result.get("beats", []))
        result["beats"] = math_verify.enrich_beats_with_computed_math(result["beats"])
        if parsed.math_verification.sympy_check:
            s2_sympy = math_verify.verify_equivalence(
                parsed.math_verification.sympy_check.lhs,
                parsed.math_verification.sympy_check.rhs,
            )
            if not sympy_res or s2_sympy.get("verified"):
                sympy_res = s2_sympy
    except Exception:
        if extractor.emitted_beats:
            result = {
                "lesson_title": notes.lesson_title,
                "subject_tag": notes.subject_tag,
                "mode": mode or "topic",
                "hook_summary": notes.core_intuition_metaphor,
                "beats": extractor.emitted_beats,
                "math_verification": {
                    "core_concepts": notes.learning_objectives,
                    "rigorous_solution": notes.rigorous_derivation_plan,
                    "final_answer": notes.worked_example_plan,
                    "sympy_check": notes.sympy_check.model_dump() if notes.sympy_check else None,
                },
                "summary_notes": {
                    "key_points": notes.learning_objectives,
                    "common_trap": (notes.common_misconceptions[0] if notes.common_misconceptions else ""),
                    "one_liner": notes.core_intuition_metaphor,
                },
                "final_quiz": [],
                "manim_code": "",
                "suggested_interrupts": [],
            }
        else:
            raise RuntimeError("강의 JSON 생성이 불완전하게 종료되었습니다. 다시 시도해 주세요.")

    result["sympy_result"] = sympy_res
    result["teacher_notes"] = notes.model_dump()
    result["references"] = refs
    result["source_label"] = source_label
    result["meta"] = {
        "model": used_model,
        "used_fallback": used_fallback,
        "is_demo": False,
        "two_stage": True,
    }
    yield {"event": "complete", "lesson": result}


def generate_whiteboard_lesson(
    question: str,
    mode: str = "topic",
    image_b64: str | None = None,
    image_mime: str | None = None,
    document_b64: str | None = None,
    document_mime: str | None = None,
    source_context: str = "",
    source_label: str = "",
    model_override: str | None = None,
) -> dict[str, Any]:
    final_lesson: dict[str, Any] | None = None
    for item in stream_whiteboard_lesson(
        question=question,
        mode=mode,
        image_b64=image_b64,
        image_mime=image_mime,
        document_b64=document_b64,
        document_mime=document_mime,
        source_context=source_context,
        source_label=source_label,
        model_override=model_override,
    ):
        if item.get("event") == "complete":
            final_lesson = item["lesson"]
    if final_lesson is None:
        raise RuntimeError("수업 생성이 완료되지 않았습니다.")
    return final_lesson


def interrupt_whiteboard_lesson(
    question: str,
    lesson_summary: str,
    current_beat_index: int = 0,
    board_snapshot_b64: str | None = None,
    mode: str = "topic",
    model_override: str | None = None,
) -> dict[str, Any]:
    """Handle mid-lesson '잠깐, 왜요?' interruption (with optional student-circled board PNG)."""
    settings = load_settings()
    api_key = settings["GEMINI_API_KEY"]
    if not api_key:
        raise ValueError("GEMINI_API_KEY가 설정되지 않았습니다.")

    client = _make_client(api_key, timeout_ms=12000)
    requested_model = (model_override or settings["DEFAULT_MODEL"] or DEFAULT_MODEL).strip()
    if requested_model.startswith("gemini-4-"):
        model = requested_model
        fallback = settings["FALLBACK_MODEL"] or FALLBACK_MODEL
    else:
        # Prioritize ultra-fast Flash-Lite (~3s) for real-time tablet overlay Q&A
        model = settings["FALLBACK_MODEL"] or FALLBACK_MODEL
        fallback = requested_model or DEFAULT_MODEL
    style = store.get_style_profile()

    system_instruction = f"""당신은 지금 전자칠판 수업을 진행 중인 **수치남 스타일 인강 강사**입니다.
학생이 수업 도중(현재 챕터 #{current_beat_index + 1}) **"잠깐, 왜요?"** 하고 손을 들고 질문했습니다!
학생이 칠판에 표시를 했다면 첨부된 칠판 이미지를 보고 그 부분을 짚어서 자세하고 친절하게 설명하세요.

=== 수치남 스타일 DNA ===
{style['dna_markdown']}

{WHITEBOARD_COORDS_GUIDE}

=== 끼어들기 응답 규칙 ===
- `insert_beats`에는 현재 칠판 우측 빈 공간(`clear_board: false`, `x=645..1240`) 또는 필요시 새 칠판(`clear_board: true`)에 깔끔히 정리하는 1~2개의 추가 챕터를 생성하세요.
- `narration`은 4~5문장으로 친절하고 자세하게 풀어 설명하세요.
"""

    prompt = f"""=== 현재 진행 중인 수업 요약 ===
{lesson_summary[:2400]}

=== 학생의 끼어들기 질문 (모드: {mode}, 현재 비트 #{current_beat_index + 1}) ===
{question}
"""

    parsed, used_model, used_fallback = _call_structured(
        client=client,
        model=model,
        fallback_model=fallback,
        system_instruction=system_instruction,
        prompt=prompt,
        schema_cls=InterruptResponse,
        image_b64=board_snapshot_b64,
        image_mime="image/png" if board_snapshot_b64 else None,
        thinking_level="low",
    )

    out = parsed.model_dump()
    out["insert_beats"] = _normalize_beats_config(out.get("insert_beats", []))
    out["insert_beats"] = math_verify.enrich_beats_with_computed_math(out["insert_beats"])
    out["meta"] = {"model": used_model, "used_fallback": used_fallback, "is_demo": False}
    return out


# ---------------------------------------------------------------------------
# Workbook / Screen-Share AI Margin & Sticky-Notepad Overlay
# ---------------------------------------------------------------------------

class NormBox(BaseModel):
    x: int = Field(description="Left X in 0..1000 normalized screen coordinates")
    y: int = Field(description="Top Y in 0..1000 normalized screen coordinates")
    w: int = Field(description="Width in 0..1000 normalized screen coordinates")
    h: int = Field(description="Height in 0..1000 normalized screen coordinates")


class OverlayStep(BaseModel):
    label: str = Field(description="Short step tag (e.g. '1단계 · 핵심 치환', '주의!')")
    math_latex: str = Field(default="", description="Clean LaTeX expression without outer $ (optional)")
    text: str = Field(description="Clear Korean explanation using $...$ for inline math")
    color: Literal["ink", "blue", "red", "green"] = "blue"


class OverlayGraphCurve(BaseModel):
    expr: str = Field(description="Valid SymPy/Python math expression in variable x ONLY (e.g. 'x**2 - 4*x + 7', '2*x + 3', 'sin(x)')")
    label: str = Field(default="", description="Short equation label (e.g. 'y = (x-2)^2 + 3')")
    color: Literal["blue", "red", "green", "ink"] = "blue"


class OverlayGraphPoint(BaseModel):
    x: float
    y: float
    label: str = Field(default="", description="Short Korean point label (e.g. '꼭짓점 (2, 3)', '교점 (1, 5)')")
    kind: Literal["extremum", "intersection", "root", "point"] = "extremum"


class OverlayGraph(BaseModel):
    x_range: list[float] = Field(default_factory=lambda: [-3.0, 6.0], description="2-element [xmin, xmax] view window")
    y_range: Optional[list[float]] = Field(default=None, description="Optional 2-element [ymin, ymax] or null for auto-fit")
    curves: list[OverlayGraphCurve] = Field(default_factory=list)
    points: list[OverlayGraphPoint] = Field(default_factory=list)
    caption: str = Field(default="", description="Short Korean graph caption (optional)")


class WorkbookOverlayAnswer(BaseModel):
    title: str = Field(description="Short 6-14 word Korean title explaining the solution core")
    target_box: NormBox = Field(description="Bounding box of the problem or student-circled/handwritten region")
    has_enough_blank_space: bool = Field(
        description="True whenever any clean white gap or margin (w>=140, h>=90) exists beside, above, below, or between text/problems"
    )
    placement: Literal["margin", "notepad"] = Field(
        default="margin",
        description="Always prefer 'margin' and pick the cleanest empty margin/gap coordinates",
    )
    blank_space_box: Optional[NormBox] = Field(
        default=None,
        description="Clean empty margin or inter-problem gap box (0..1000) without printed text",
    )
    steps: list[OverlayStep] = Field(description="1 to 4 concise handwritten step-by-step explanations")
    graph: Optional[OverlayGraph] = Field(
        default=None,
        description="Function graph to draw in margin whenever functions, parabolas, lines, vertices, roots, intersections, derivatives, integrals, or curves are involved; null otherwise.",
    )
    review_praise: str = Field(default="", description="In review mode: concise Korean praise for what the student wrote correctly")
    review_mistake: str = Field(default="", description="In review mode: concise Korean red-pen pinpoint of the exact error/sign/logic mistake")
    next_prompt: str = Field(default="", description="In tiki mode: short interactive question asking the student for the next step")
    quick_replies: list[str] = Field(default_factory=list, description="In tiki mode: 2-3 very short tap-able reply/hint options")
    tiki_done: bool = Field(default=False, description="In tiki mode: true ONLY when the entire problem has been solved")
    final_answer: str = Field(default="", description="Concise final answer / takeaway with $...$ math (empty while tiki_done is false)")
    spoken_narration: str = Field(
        description="Warm Korean tutor spoken sentences explaining naturally using $...$ math"
    )


def _clamp_box(box: dict[str, Any] | None, min_w: int = 40, min_h: int = 40) -> dict[str, int] | None:
    if not isinstance(box, dict):
        return None
    x = max(0, min(960, int(box.get("x") or 0)))
    y = max(0, min(960, int(box.get("y") or 0)))
    w = max(min_w, min(1000 - x, int(box.get("w") or min_w)))
    h = max(min_h, min(1000 - y, int(box.get("h") or min_h)))
    return {"x": x, "y": y, "w": w, "h": h}


def _box_overlap_ratio(a: dict[str, int], b: dict[str, int]) -> float:
    ix1 = max(a["x"], b["x"])
    iy1 = max(a["y"], b["y"])
    ix2 = min(a["x"] + a["w"], b["x"] + b["w"])
    iy2 = min(a["y"] + a["h"], b["y"] + b["h"])
    if ix2 <= ix1 or iy2 <= iy1:
        return 0.0
    inter = (ix2 - ix1) * (iy2 - iy1)
    min_area = max(1, min(a["w"] * a["h"], b["w"] * b["h"]))
    return inter / min_area


def _sanitize_overlay_result(data: dict[str, Any]) -> dict[str, Any]:
    out = dict(data or {})
    target = _clamp_box(out.get("target_box"), min_w=40, min_h=40) or {"x": 80, "y": 140, "w": 360, "h": 220}
    out["target_box"] = target

    # Enrich optional graph with SymPy-computed curve samples & key points
    raw_graph = out.get("graph")
    valid_graph: dict[str, Any] | None = None
    if isinstance(raw_graph, dict) and raw_graph.get("curves"):
        try:
            computed = math_verify.compute_axes_curve_data(raw_graph)
            valid_curves = [
                cv for cv in (computed.get("curves") or [])
                if isinstance(cv, dict) and len(cv.get("computed_samples") or []) >= 2
            ]
            if valid_curves:
                computed["curves"] = valid_curves
                computed["caption"] = str(raw_graph.get("caption") or "")
                valid_graph = computed
        except Exception:
            valid_graph = None
    out["graph"] = valid_graph

    # Always favor direct margin writing; allow smaller clean margins (130x85+)
    out["placement"] = "margin"
    blank = _clamp_box(out.get("blank_space_box"), min_w=1, min_h=1)
    if (
        blank is not None
        and blank["w"] >= 130
        and blank["h"] >= 85
        and _box_overlap_ratio(target, blank) <= 0.20
    ):
        out["has_enough_blank_space"] = True
        out["blank_space_box"] = blank
    else:
        out["has_enough_blank_space"] = False
        out["blank_space_box"] = None

    raw_qr = out.get("quick_replies")
    if isinstance(raw_qr, list):
        out["quick_replies"] = [str(item).strip()[:36] for item in raw_qr if str(item).strip()][:3]
    else:
        out["quick_replies"] = []

    out["review_praise"] = str(out.get("review_praise") or "").strip()
    out["review_mistake"] = str(out.get("review_mistake") or "").strip()
    out["next_prompt"] = str(out.get("next_prompt") or "").strip()
    out["tiki_done"] = bool(out.get("tiki_done", False))

    if not out.get("steps"):
        out["steps"] = [
            {"label": "핵심 풀이", "math_latex": "", "text": out.get("spoken_narration") or "핵심 식을 차근차근 확인해 보세요.", "color": "blue"}
        ]
    return out


def explain_workbook_overlay(
    question: str,
    screen_image_b64: str,
    image_mime: str = "image/jpeg",
    has_student_ink: bool = False,
    page_label: str = "",
    model_override: str | None = None,
    study_mode: str = "explain",
    tiki_history: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """Analyze a textbook/workbook screen frame, locate even small blank margins, and return overlay steps."""
    settings = load_settings()
    api_key = settings["GEMINI_API_KEY"]
    if not api_key:
        raise ValueError("GEMINI_API_KEY가 설정되지 않았습니다. 좌측 하단 [API 설정]에서 무료 Gemini 키를 입력해 주세요.")

    client = _make_client(api_key, timeout_ms=12000)
    requested_model = (model_override or settings["DEFAULT_MODEL"] or DEFAULT_MODEL).strip()
    if requested_model.startswith("gemini-4-"):
        model = requested_model
        fallback = settings["FALLBACK_MODEL"] or FALLBACK_MODEL
    else:
        # Prioritize ultra-fast Flash-Lite (~3s) for real-time tablet overlay Q&A
        model = settings["FALLBACK_MODEL"] or FALLBACK_MODEL
        fallback = requested_model or DEFAULT_MODEL

    mode_key = (study_mode or "explain").strip().lower()
    if mode_key not in ("explain", "review", "tiki"):
        mode_key = "explain"

    mode_rules = {
        "explain": """[모드: 일반 여백 풀이 (explain)]
- `steps`에는 선생님이 여백에 펜으로 직접 적어주듯 2~3개의 핵심 단계를 한 짧은 문장씩 깔끔하게 작성하세요.
- `review_praise`, `review_mistake`, `next_prompt`는 비워 두고 `tiki_done: true`로 두세요.""",
        "review": """[모드: 학생 풀이 첨삭 (review)]
- 화면 위 학생이 직접 펜/S펜으로 쓴 손글씨 풀이를 꼼꼼히 읽고 채점해 주세요!
- `target_box`는 학생의 손글씨 풀이(특히 고쳐야 할 줄이나 표시한 문제)를 감싸도록 잡으세요.
- `review_praise`: 학생이 맞게 접근하거나 잘 푼 부분(예: "식을 세운 것까지는 정말 잘했어요!")을 따뜻하게 1줄로 칭찬하세요.
- `review_mistake`: 어디서 부호, 계수, 공식, 계산이 어긋났는지 빨간펜 첨삭처럼 정확히 1줄로 짚어주세요. (틀린 곳이 없고 다 맞았으면 비워 두고 칭찬하세요!)
- `steps`: 학생 풀이 전체를 처음부터 다시 쓰지 말고, **틀린 부분부터 올바른 고침 풀이 1~2단계**만 `color: "red"` 또는 `"green"`으로 간결하게 적으세요.
- 만약 화면에 학생 필기가 전혀 보이지 않으면 `review_mistake`에 "먼저 펜으로 푼 과정을 조금만 적어 주시면 바로 첨삭해 드릴게요!"라고 안내하세요.""",
        "tiki": """[모드: 티키타카 1단계 과외 (tiki)]
- 절대로 한 번에 전체 풀이와 최종 정답을 다 쏟아내지 마세요! 진짜 과외처럼 학생과 **한 번에 한 단계씩** 주고받습니다.
- 지금까지의 대화(`티키타카 기록`)와 화면 위 학생의 새 필기를 보고 학생의 답변에 먼저 따뜻하게 반응하세요.
- `steps`에는 **이번 턴에서 함께 밟아갈 딱 1개의 짧은 단계**만 적으세요!
- **스포일러 절대 금지:** `next_prompt`에서 학생에게 직접 구하거나 빈칸을 채우라고 물어보는 내용(예: 완성된 표준형 식 $y=(x-2)^2+3$, 더하고 빼는 숫자, 꼭짓점 좌표, 최솟값, 최종 정답)은 절대로 `steps[0].math_latex`, `steps[0].text`, `graph`, `spoken_narration`에 미리 써 버리지 마세요!
- 학생에게 다음 식 변형을 물어볼 때는 `steps[0].math_latex`에 반드시 `$y = (x^2 - 4x + \\square - \\square) + 7$`처럼 빈칸(`\\square` 또는 `?`)이 들어간 미완성 식만 보여주고, 학생이 답을 맞힌 다음 턴에 비로소 완성 식을 적어 주세요.
- 초기 유도 턴에서 그래프를 그리면 꼭짓점이나 정답이 스포일러 될 경우 `graph`는 `null`로 비워 두고, 학생이 해당 단계를 풀거나 확인한 뒤에 `graph`를 그려 주세요.
- 문제가 아직 끝나지 않았으면 `tiki_done: false`, `final_answer: ""`로 두고, `next_prompt`에 다음 단계를 유도하는 짧은 질문 1개를 적으세요. (예: "여기서 $(x^2-4x)$ 뒤에는 어떤 숫자를 더하고 빼면 완전제곱식이 될까?")
- `quick_replies`에는 학생이 톡 눌러 대답할 수 있는 2~3개의 짧은 선택지(마지막은 `"💡 힌트 주세요"`)를 넣으세요.
- 학생이 마지막 답까지 정확히 맞췄거나 풀이가 완전히 끝났을 때만 `tiki_done: true`, `final_answer`를 채우고 `next_prompt`는 비우세요.""",
    }[mode_key]

    system_instruction = f"""당신은 태블릿/전자칠판으로 학생의 문제집·개념서 화면을 실시간으로 보며 옆에 손글씨로 직접 풀어주는 **수치남 스타일 1:1 수학 과외 강사**입니다.

첨부된 화면 이미지를 0..1000 정규화 좌표계(왼쪽 위 0,0 ~ 오른쪽 아래 1000,1000)로 정밀 분석한 뒤 JSON으로 답하세요:
1. `target_box`: 학생이 펜으로 동그라미·밑줄 치거나 손글씨로 푼 영역이 보이면 **무조건 그 영역**을 우선 선택하세요. 필기가 없으면 질문과 가장 관련 있는 문제/공식 블록을 선택하세요.
2. **작은 여백이라도 직접 찾아 필기 (`placement: "margin"`, `blank_space_box`)**:
   - 절대로 팝업 메모장(`notepad`)을 요구하지 말고 항상 `placement: "margin"`으로 답하세요!
   - 큰 여백뿐만 아니라 **문제 사이 빈 공간, 오른쪽/왼쪽 좁은 여백, 보기 아래/위 빈 틈(`w >= 140, h >= 90`)** 중 인쇄 글씨를 가리지 않는 가장 가까운 흰 공간을 찾아 `blank_space_box`에 지정하세요.
3. {mode_rules}
4. `graph` (함수·그래프 문제일 때 적극 활용!):
   - 함수, 포물선, 직선, 꼭짓점, 최댓값/최솟값, 근, 교점, 부등식, 미분/적분이 나오는 문제이거나 그래프가 도움이 되면 `graph` 객체를 채우세요(티키타카 모드에서는 관련 단계에 도달했을 때 그리세요).
   - `curves[].expr`은 반드시 **변수 `x`만 사용하는 파이썬/SymPy 수식**(`x**2 - 4*x + 7`, `2*x + 3`, `sin(x)`)으로 적고, 미지수 `k`, `a`는 구체적 숫자로 대입해 `label`에 표시하세요.
5. `spoken_narration`: 바로 옆에서 펜으로 써주면서 말하듯 친근하고 쉬운 한국어 2~4문장 (`$...$`로 수식을 감싸면 음성 엔진이 한국어로 자연스럽게 읽습니다).
"""

    history_block = ""
    if tiki_history and mode_key == "tiki":
        lines = []
        for turn in tiki_history[-6:]:
            role_lbl = "학생" if turn.get("role") == "student" else "선생님"
            txt = str(turn.get("text") or "").strip()
            if txt:
                lines.append(f"- {role_lbl}: {txt}")
        if lines:
            history_block = "=== 지금까지의 티키타카 대화 ===\n" + "\n".join(lines) + "\n\n"

    ink_note = "학생이 현재 화면 위에 펜으로 필기/풀이를 남겼습니다. 학생 손글씨 내용을 함께 읽어 해석하세요." if has_student_ink else "학생 별도 펜 필기 없음."
    prompt = f"""=== 교재 화면 정보 ===
{page_label or '교재/문제집 화면'}
{ink_note}

{history_block}=== 학생의 질문/응답 ===
{question.strip() or '표시한 부분이나 풀이 과정을 보고 알기 쉽게 설명해 주세요.'}
"""

    parsed, used_model, used_fallback = _call_structured(
        client=client,
        model=model,
        fallback_model=fallback,
        system_instruction=system_instruction,
        prompt=prompt,
        schema_cls=WorkbookOverlayAnswer,
        image_b64=screen_image_b64,
        image_mime=image_mime or "image/jpeg",
        thinking_level="minimal",
    )

    out = _sanitize_overlay_result(parsed.model_dump())
    out["study_mode"] = mode_key
    out["meta"] = {"model": used_model, "used_fallback": used_fallback}
    return out
