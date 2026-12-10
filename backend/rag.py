"""Hybrid Korean math RAG: BM25 + n-gram matching + optional Gemini embedding cosine similarity."""
from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any

from backend import store


def tokenize_korean_math(text: str) -> list[str]:
    """Extract Korean tokens, character bigrams for Korean words, Latin words, and numbers."""
    text = (text or "").lower()
    raw_words = re.findall(r"[가-힣]+|[a-zA-Z_]+|\d+", text)
    tokens: list[str] = []
    for w in raw_words:
        tokens.append(w)
        # Korean compound terms (e.g., 복소평면, 등비수열, 리만가설) benefit from 2-char shingles
        if re.fullmatch(r"[가-힣]{3,}", w):
            for i in range(len(w) - 1):
                tokens.append(w[i : i + 2])
    return tokens


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return 0.0
    return dot / (na * nb)


def _best_excerpt(text: str, query_tokens: set[str], max_chars: int = 850) -> str:
    clean = (text or "").strip()
    if len(clean) <= max_chars:
        return clean
    best_idx = 0
    best_hits = -1
    step = 180
    for start in range(0, max(1, len(clean) - max_chars + 1), step):
        window = clean[start : start + max_chars].lower()
        hits = sum(1 for tok in query_tokens if len(tok) >= 2 and tok in window)
        if hits > best_hits:
            best_hits = hits
            best_idx = start
    excerpt = clean[best_idx : best_idx + max_chars].strip()
    if best_idx > 0:
        excerpt = "..." + excerpt
    if best_idx + max_chars < len(clean):
        excerpt = excerpt + "..."
    return excerpt


def retrieve_references(
    query: str,
    top_k: int = 3,
    query_embedding: list[float] | None = None,
) -> list[dict[str, Any]]:
    """Rank synced 수치남 videos by BM25 (+ embedding cosine when available)."""
    videos = store.list_videos()
    if not videos:
        return []

    q_tokens = tokenize_korean_math(query)
    if not q_tokens:
        # Return most recent long-form videos as style exemplars
        longs = [v for v in videos if v.get("transcript_clean")]
        return [
            {
                "video_id": v["video_id"],
                "title": v["title"],
                "video_type": v["video_type"],
                "duration_sec": v["duration_sec"],
                "url": v["url"],
                "score": 0.0,
                "excerpt": (v["transcript_clean"] or v["description"])[:850],
            }
            for v in longs[:top_k]
        ]

    docs_tokens: list[list[str]] = []
    for v in videos:
        # Weight title 3x, description 1.5x (approx 2x), transcript 1x
        title_toks = tokenize_korean_math(v.get("title", "")) * 3
        desc_toks = tokenize_korean_math(v.get("description", "")) * 2
        trans_toks = tokenize_korean_math(v.get("transcript_clean", ""))
        docs_tokens.append(title_toks + desc_toks + trans_toks)

    n_docs = len(docs_tokens)
    avg_dl = sum(len(d) for d in docs_tokens) / max(1, n_docs)
    df: Counter[str] = Counter()
    for d in docs_tokens:
        df.update(set(d))

    k1 = 1.5
    b = 0.75
    q_unique = list(dict.fromkeys(q_tokens))
    bm25_scores: list[float] = []

    for d in docs_tokens:
        dl = len(d) or 1
        tf = Counter(d)
        score = 0.0
        for term in q_unique:
            if tf[term] == 0:
                continue
            idf = math.log(1.0 + (n_docs - df[term] + 0.5) / (df[term] + 0.5))
            denom = tf[term] + k1 * (1.0 - b + b * dl / max(1.0, avg_dl))
            score += idf * (tf[term] * (k1 + 1.0)) / denom
        bm25_scores.append(score)

    max_bm25 = max(bm25_scores) if bm25_scores else 0.0
    stored_embs = store.get_all_embeddings() if query_embedding else {}

    scored: list[tuple[float, dict[str, Any]]] = []
    q_tok_set = set(q_tokens)
    for idx, v in enumerate(videos):
        bm_norm = (bm25_scores[idx] / max_bm25) if max_bm25 > 0 else 0.0
        if query_embedding and v["video_id"] in stored_embs:
            cos = max(0.0, _cosine(query_embedding, stored_embs[v["video_id"]]))
            final_score = 0.6 * cos + 0.4 * bm_norm
        else:
            final_score = bm_norm

        # Slight bonus for having a rich transcript
        if len(v.get("transcript_clean", "")) > 200:
            final_score += 0.03

        scored.append((final_score, v))

    scored.sort(key=lambda x: x[0], reverse=True)
    results: list[dict[str, Any]] = []
    for score, v in scored[:top_k]:
        source_text = v.get("transcript_clean") or v.get("description") or ""
        results.append(
            {
                "video_id": v["video_id"],
                "title": v["title"],
                "video_type": v["video_type"],
                "duration_sec": v["duration_sec"],
                "url": v["url"],
                "score": round(float(score), 4),
                "excerpt": _best_excerpt(source_text, q_tok_set, max_chars=850),
            }
        )
    return results
