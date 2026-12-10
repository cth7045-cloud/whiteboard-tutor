"""SQLite persistence for videos, style profile, embeddings, and chat sessions."""
from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from backend.config import DB_PATH, ensure_dirs

DEFAULT_STYLE_DNA_MARKDOWN = """# 수치남(@수치남-l3z) 수학 설명 스타일 DNA

## 1. 오프닝 훅 (0~15초)
- "안녕하세요 여러분" 같은 교과서식 인사 없이 **바로 문제의 충격 포인트나 직관적 의문**을 던진다.
- 자주 쓰는 훅:
  - "이 문제, 감이 없으면 전멸이라고 합니다. 근데 그 '감'이 대체 뭘까요?"
  - "답 나왔다고 좋아하면 안 되는 문제입니다. 왜 대부분 여기서 걸렸을까요?"
  - "이 식, 되게 무섭게 생겼죠? 먼저 정체부터 번역하고 가겠습니다."

## 2. 직관 번역 & 시각적 비유 (핵심 무기)
- 추상적인 수식/기호를 **움직임·도형·일상 게임**으로 먼저 번역한다.
  - 예: 복소수 곱셈 $\\cos\\theta + i\\sin\\theta$ → "원 12칸 위를 점프하는 마리오"
  - 예: 리만 제타 함수의 영점 → "소수의 불규칙함이 만들어내는 물결(파동)의 공명"
  - 예: 등비수열 $r$ → "앞뒤 항 간격이 $r$배로 벌어지거나 좁혀지는 배율"
- "외우지 마세요, 그림으로 보면 당연합니다" 톤으로 원리를 먼저 납득시킨 뒤 수식으로 확인한다.

## 3. 말투 & 호흡
- 친근하면서도 속도감 있는 구어체: `~인데요`, `~거죠`, `~한번 볼게요`, `~딱 떨어집니다`, `~이게 정체입니다`.
- 중간에 시청자에게 생각할 틈을 준다: *"잠깐 멈추고 풀어 보셔도 좋습니다"*, *"여기서 한 번만 더 의심해 볼게요"*.
- 수식이 길어질 때는 "여기만 챙기면 끝까지 갈 수 있습니다"처럼 핵심 불변량/아이디어 하나만 짚어준다.

## 4. 함정 & 출제 의도 짚기
- 학생들이 가장 자연스럽게 빠지는 착각을 콕 집는다:
  - *"공비가 양수라고 했지, 커진다고는 안 했습니다 ($r > 1$뿐 아니라 $0 < r < 1$도 가능)"*
  - *"근이 나왔다고 끝이 아니라, 정의역/부호 조건에 걸리는지 꼭 확인해야 합니다"*

## 5. 마무리 한 줄 요약
- 장황한 복습 대신, 문제 전체를 꿰뚫는 **압축된 한 줄 직관**으로 깔끔하게 닫는다.
"""

DEFAULT_STYLE_DNA_JSON: dict[str, Any] = {
    "persona": "수치남 (수학 좀 치는 남자)",
    "tone": "직관적, 위트 있고 템포 빠른 구어체, 본질 중심",
    "hook_patterns": [
        "이렇게 내면 누가 풂? 근데 원리를 알면 바로 보입니다",
        "식이 무섭게 생겼는데, 먼저 정체부터 번역하고 가겠습니다",
        "너무 자연스러워서 다들 틀리는 포인트가 여기 숨어 있습니다",
    ],
    "cadence_markers": ["~인데요", "~거죠", "자, 한번 볼게요", "이게 정체입니다", "여기만 챙기면 끝납니다"],
    "analogy_strategy": "추상 수식을 기하 회전, 점프, 파동, 간격 배율 등 눈앞에 그려지는 움직임으로 번역",
    "trap_strategy": "당연하다고 넘기기 쉬운 숨은 조건(부호, 0<r<1, 등호 성립, 정의역)을 정면으로 지적",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_conn() -> sqlite3.Connection:
    ensure_dirs()
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = get_conn()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS videos (
                video_id TEXT PRIMARY KEY,
                channel_handle TEXT NOT NULL,
                title TEXT NOT NULL,
                video_type TEXT NOT NULL DEFAULT 'video',
                duration_sec INTEGER NOT NULL DEFAULT 0,
                description TEXT NOT NULL DEFAULT '',
                chapters_json TEXT NOT NULL DEFAULT '[]',
                transcript_raw TEXT NOT NULL DEFAULT '',
                transcript_clean TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL,
                published_at TEXT NOT NULL DEFAULT '',
                synced_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS style_profile (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                dna_markdown TEXT NOT NULL,
                dna_json TEXT NOT NULL,
                video_count INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS embeddings (
                video_id TEXT PRIMARY KEY,
                model TEXT NOT NULL,
                vector_json TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (video_id) REFERENCES videos(video_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'tutor',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content_text TEXT NOT NULL DEFAULT '',
                image_data_url TEXT NOT NULL DEFAULT '',
                payload_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
            );
            """
        )
        row = conn.execute("SELECT id FROM style_profile WHERE id = 1").fetchone()
        if not row:
            conn.execute(
                """
                INSERT INTO style_profile (id, dna_markdown, dna_json, video_count, updated_at)
                VALUES (1, ?, ?, 0, ?)
                """,
                (DEFAULT_STYLE_DNA_MARKDOWN, json.dumps(DEFAULT_STYLE_DNA_JSON, ensure_ascii=False), _now_iso()),
            )
        conn.commit()
    finally:
        conn.close()


def upsert_video(video: dict[str, Any]) -> None:
    conn = get_conn()
    try:
        conn.execute(
            """
            INSERT INTO videos (
                video_id, channel_handle, title, video_type, duration_sec,
                description, chapters_json, transcript_raw, transcript_clean,
                url, published_at, synced_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(video_id) DO UPDATE SET
                channel_handle=excluded.channel_handle,
                title=excluded.title,
                video_type=excluded.video_type,
                duration_sec=excluded.duration_sec,
                description=excluded.description,
                chapters_json=excluded.chapters_json,
                transcript_raw=excluded.transcript_raw,
                transcript_clean=excluded.transcript_clean,
                url=excluded.url,
                published_at=COALESCE(NULLIF(excluded.published_at, ''), videos.published_at),
                synced_at=excluded.synced_at
            """,
            (
                video["video_id"],
                video.get("channel_handle", "@수치남-l3z"),
                video.get("title", ""),
                video.get("video_type", "video"),
                int(video.get("duration_sec", 0) or 0),
                video.get("description", ""),
                json.dumps(video.get("chapters", []), ensure_ascii=False),
                video.get("transcript_raw", ""),
                video.get("transcript_clean", ""),
                video.get("url", f"https://www.youtube.com/watch?v={video['video_id']}"),
                video.get("published_at", ""),
                video.get("synced_at", _now_iso()),
            ),
        )
        conn.commit()
    finally:
        conn.close()


def list_videos(search: str = "", video_type: str = "all") -> list[dict[str, Any]]:
    conn = get_conn()
    try:
        sql = "SELECT * FROM videos WHERE 1=1"
        params: list[Any] = []
        if video_type in ("video", "short"):
            sql += " AND video_type = ?"
            params.append(video_type)
        if search.strip():
            like = f"%{search.strip()}%"
            sql += " AND (title LIKE ? OR description LIKE ? OR transcript_clean LIKE ?)"
            params.extend([like, like, like])
        sql += " ORDER BY published_at DESC, synced_at DESC"
        rows = conn.execute(sql, params).fetchall()
        out: list[dict[str, Any]] = []
        for r in rows:
            d = dict(r)
            d["chapters"] = json.loads(d.pop("chapters_json", "[]") or "[]")
            out.append(d)
        return out
    finally:
        conn.close()


def get_video(video_id: str) -> dict[str, Any] | None:
    conn = get_conn()
    try:
        r = conn.execute("SELECT * FROM videos WHERE video_id = ?", (video_id,)).fetchone()
        if not r:
            return None
        d = dict(r)
        d["chapters"] = json.loads(d.pop("chapters_json", "[]") or "[]")
        return d
    finally:
        conn.close()


def get_counts() -> dict[str, int]:
    conn = get_conn()
    try:
        v_count = conn.execute("SELECT COUNT(*) FROM videos").fetchone()[0]
        t_count = conn.execute("SELECT COUNT(*) FROM videos WHERE length(transcript_clean) > 30").fetchone()[0]
        e_count = conn.execute("SELECT COUNT(*) FROM embeddings").fetchone()[0]
        return {"videos": int(v_count), "with_transcripts": int(t_count), "embeddings": int(e_count)}
    finally:
        conn.close()


def get_style_profile() -> dict[str, Any]:
    conn = get_conn()
    try:
        r = conn.execute("SELECT * FROM style_profile WHERE id = 1").fetchone()
        if not r:
            return {
                "dna_markdown": DEFAULT_STYLE_DNA_MARKDOWN,
                "dna_json": DEFAULT_STYLE_DNA_JSON,
                "video_count": 0,
                "updated_at": _now_iso(),
            }
        return {
            "dna_markdown": r["dna_markdown"],
            "dna_json": json.loads(r["dna_json"] or "{}"),
            "video_count": int(r["video_count"]),
            "updated_at": r["updated_at"],
        }
    finally:
        conn.close()


def update_style_profile(dna_markdown: str, dna_json: dict[str, Any] | None = None, video_count: int | None = None) -> dict[str, Any]:
    current = get_style_profile()
    new_json = dna_json if dna_json is not None else current["dna_json"]
    new_count = video_count if video_count is not None else current["video_count"]
    now = _now_iso()
    conn = get_conn()
    try:
        conn.execute(
            """
            INSERT INTO style_profile (id, dna_markdown, dna_json, video_count, updated_at)
            VALUES (1, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                dna_markdown=excluded.dna_markdown,
                dna_json=excluded.dna_json,
                video_count=excluded.video_count,
                updated_at=excluded.updated_at
            """,
            (dna_markdown, json.dumps(new_json, ensure_ascii=False), int(new_count), now),
        )
        conn.commit()
    finally:
        conn.close()
    return get_style_profile()


def upsert_embedding(video_id: str, model: str, vector: list[float]) -> None:
    conn = get_conn()
    try:
        conn.execute(
            """
            INSERT INTO embeddings (video_id, model, vector_json, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(video_id) DO UPDATE SET
                model=excluded.model,
                vector_json=excluded.vector_json,
                updated_at=excluded.updated_at
            """,
            (video_id, model, json.dumps(vector), _now_iso()),
        )
        conn.commit()
    finally:
        conn.close()


def get_all_embeddings() -> dict[str, list[float]]:
    conn = get_conn()
    try:
        rows = conn.execute("SELECT video_id, vector_json FROM embeddings").fetchall()
        return {r["video_id"]: json.loads(r["vector_json"]) for r in rows}
    finally:
        conn.close()


def create_session(title: str = "새 수학 질문", mode: str = "tutor") -> dict[str, Any]:
    sid = uuid.uuid4().hex[:12]
    now = _now_iso()
    conn = get_conn()
    try:
        conn.execute(
            "INSERT INTO sessions (id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (sid, title[:80], mode, now, now),
        )
        conn.commit()
        return {"id": sid, "title": title[:80], "mode": mode, "created_at": now, "updated_at": now}
    finally:
        conn.close()


def list_sessions() -> list[dict[str, Any]]:
    conn = get_conn()
    try:
        rows = conn.execute("SELECT * FROM sessions ORDER BY updated_at DESC LIMIT 40").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_session(session_id: str) -> dict[str, Any] | None:
    conn = get_conn()
    try:
        s = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not s:
            return None
        msgs = conn.execute(
            "SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC",
            (session_id,),
        ).fetchall()
        out_msgs = []
        for m in msgs:
            d = dict(m)
            d["payload"] = json.loads(d.pop("payload_json", "{}") or "{}")
            out_msgs.append(d)
        res = dict(s)
        res["messages"] = out_msgs
        return res
    finally:
        conn.close()


def delete_session(session_id: str) -> None:
    conn = get_conn()
    try:
        conn.execute("DELETE FROM messages WHERE session_id = ?", (session_id,))
        conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
        conn.commit()
    finally:
        conn.close()


def add_message(
    session_id: str,
    role: str,
    content_text: str,
    image_data_url: str = "",
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    now = _now_iso()
    conn = get_conn()
    try:
        cur = conn.execute(
            """
            INSERT INTO messages (session_id, role, content_text, image_data_url, payload_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                session_id,
                role,
                content_text,
                image_data_url,
                json.dumps(payload or {}, ensure_ascii=False),
                now,
            ),
        )
        conn.execute("UPDATE sessions SET updated_at = ? WHERE id = ?", (now, session_id))
        conn.commit()
        return {
            "id": cur.lastrowid,
            "session_id": session_id,
            "role": role,
            "content_text": content_text,
            "image_data_url": image_data_url,
            "payload": payload or {},
            "created_at": now,
        }
    finally:
        conn.close()
