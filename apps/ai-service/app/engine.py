from __future__ import annotations

import re
from typing import Any
from .parser import DEFAULT_ACCESS_RULES, parse_ist_dt

STATUS_PRIORITY = {
    "Approved": 4,
    "Reference": 3,
    "Draft": 2,
    "Unapproved": 1,
}


def extract_value_and_rationale(body: str) -> tuple[str | None, str | None]:
    """
    Extracts structured (value, rationale) from decision document text.
    Supports:
    - "Final revision: <topic> is <value>, replacing <old>; reason: <rationale>."
    - "<topic> approved as <value> for the initial pilot."
    """
    text = (body or "").strip()
    if not text:
        return None, None

    # Pattern 1: Final revision: <topic> is <val>, replacing <old>; reason: <reason>
    m1 = re.search(
        r"Final revision:\s*.+?\bis\s+(.+?),\s*replacing\s+.+?;\s*reason:\s*(.+?)\.?$",
        text,
        re.IGNORECASE,
    )
    if m1:
        return m1.group(1).strip(), m1.group(2).strip().rstrip(".")

    # Pattern 2: <topic> approved as <val> for ...
    m2 = re.search(
        r"approved\s+as\s+(.+?)(?:\s+for\s+(.+?))?\.?$",
        text,
        re.IGNORECASE,
    )
    if m2:
        val = m2.group(1).strip()
        rat = m2.group(2).strip() if m2.group(2) else "Initial pilot approval"
        return val, rat

    # Pattern 3: Generic "reason: ..." extraction
    reason_match = re.search(r"reason:\s*(.+?)\.?$", text, re.IGNORECASE)
    rationale = reason_match.group(1).strip() if reason_match else None
    return text, rationale


def resolve_query(
    *,
    project_id: str,
    viewer_role: str,
    question: str,
    as_of: str,
    documents: list[dict[str, Any]],
    meetings: list[dict[str, Any]],
    messages: list[dict[str, Any]] | None = None,
    access_rules: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    rules = access_rules or DEFAULT_ACCESS_RULES
    allowed_vis = set(rules.get(viewer_role, []))
    as_of_dt = parse_ist_dt(as_of)

    # 1. Hard Visibility Gate BEFORE inspecting any content for synthesis
    if not allowed_vis:
        return {
            "project_id": project_id,
            "viewer_role": viewer_role,
            "as_of": as_of,
            "restricted_blocked": True,
            "answer": f"Access denied for viewer role '{viewer_role}'. No organizational records may be disclosed.",
            "value": None,
            "rationale": None,
            "source_ids": [],
            "superseded_ids": [],
            "unapproved_alternatives": [],
            "confidence": 1.0,
        }

    # Check if project has records up to as_of, and filter strictly by allowed visibility
    proj_docs_in_time = [
        d for d in documents
        if d.get("project_id") == project_id
        and (as_of_dt is None or (parse_ist_dt(d.get("timestamp")) is not None and parse_ist_dt(d.get("timestamp")) <= as_of_dt))
    ]
    allowed_docs = [d for d in proj_docs_in_time if d.get("visibility") in allowed_vis]

    proj_meetings_in_time = [
        m for m in meetings
        if m.get("project_id") == project_id
        and (as_of_dt is None or (parse_ist_dt(m.get("timestamp")) is not None and parse_ist_dt(m.get("timestamp")) <= as_of_dt))
    ]
    allowed_meetings = [m for m in proj_meetings_in_time if m.get("visibility") in allowed_vis]

    if not allowed_docs and proj_docs_in_time:
        # Records exist for this project, but ALL are above the viewer's clearance
        return {
            "project_id": project_id,
            "viewer_role": viewer_role,
            "as_of": as_of,
            "restricted_blocked": True,
            "answer": f"Restricted project: viewer role '{viewer_role}' does not have clearance for {project_id}.",
            "value": None,
            "rationale": None,
            "source_ids": [],
            "superseded_ids": [],
            "unapproved_alternatives": [],
            "confidence": 1.0,
        }

    if not allowed_docs:
        return {
            "project_id": project_id,
            "viewer_role": viewer_role,
            "as_of": as_of,
            "restricted_blocked": False,
            "answer": f"No records found for project {project_id} on or before {as_of}.",
            "value": None,
            "rationale": None,
            "source_ids": [],
            "superseded_ids": [],
            "unapproved_alternatives": [],
            "confidence": 0.5,
        }

    # 2. Separate Approved docs vs Draft/Unapproved/Reference
    approved_docs = [d for d in allowed_docs if d.get("status") == "Approved"]
    unapproved_docs = [d for d in allowed_docs if d.get("status") in ("Unapproved", "Draft")]

    if not approved_docs:
        draft_or_ref = sorted(
            allowed_docs,
            key=lambda x: (STATUS_PRIORITY.get(x.get("status", ""), 0), parse_ist_dt(x.get("timestamp")) or as_of_dt),
            reverse=True,
        )
        top = draft_or_ref[0]
        return {
            "project_id": project_id,
            "viewer_role": viewer_role,
            "as_of": as_of,
            "restricted_blocked": False,
            "answer": f"No approved decision existed for {project_id} as of {as_of}. Earliest visible record is {top.get('status')} ({top.get('doc_id')}): {top.get('body')}",
            "value": None,
            "rationale": None,
            "source_ids": [top["doc_id"]] if top.get("doc_id") else [],
            "superseded_ids": [],
            "unapproved_alternatives": [d.get("body", "") for d in unapproved_docs if d.get("body")],
            "confidence": 0.7,
        }

    # 3. Walk supersedes_doc chains among visible Approved docs up to as_of
    superseded_set = {d["supersedes_doc"] for d in approved_docs if d.get("supersedes_doc")}
    active_approved = [d for d in approved_docs if d.get("doc_id") not in superseded_set]
    if not active_approved:
        active_approved = approved_docs

    active_approved.sort(
        key=lambda d: parse_ist_dt(d.get("timestamp")) or as_of_dt,
        reverse=True,
    )
    current_doc = active_approved[0]
    current_doc_id = current_doc.get("doc_id")

    value, rationale = extract_value_and_rationale(current_doc.get("body", ""))

    # Gather citations: current authoritative doc + superseded chain + corroborating meetings
    source_ids: list[str] = []
    if current_doc_id:
        source_ids.append(current_doc_id)

    # Trace backwards through supersedes_doc chain (multi-hop safe)
    superseded_ids: list[str] = []
    doc_lookup = {d.get("doc_id"): d for d in approved_docs if d.get("doc_id")}
    cursor = current_doc.get("supersedes_doc")
    seen = {current_doc_id}
    while cursor and cursor in doc_lookup and cursor not in seen:
        seen.add(cursor)
        superseded_ids.append(cursor)
        source_ids.append(cursor)
        cursor = doc_lookup[cursor].get("supersedes_doc")

    # Corroborating meeting transcripts that cite current_doc_id
    for mt in allowed_meetings:
        excerpt = mt.get("transcript_excerpt") or ""
        if current_doc_id and current_doc_id in excerpt and mt.get("meeting_id"):
            source_ids.append(mt["meeting_id"])

    # Unapproved alternatives (surfaced for transparency, never replacing approved value)
    unapproved_alts = [d.get("body", "") for d in unapproved_docs if d.get("body")]

    answer_parts = [f"Authoritative decision ({current_doc_id}): {value}."]
    if rationale:
        answer_parts.append(f"Reason: {rationale}.")
    if superseded_ids:
        answer_parts.append(f"Supersedes: {', '.join(superseded_ids)}.")

    return {
        "project_id": project_id,
        "viewer_role": viewer_role,
        "as_of": as_of,
        "restricted_blocked": False,
        "answer": " ".join(answer_parts),
        "value": value,
        "rationale": rationale,
        "source_ids": source_ids,
        "superseded_ids": superseded_ids,
        "unapproved_alternatives": unapproved_alts,
        "confidence": 0.98,
    }


def _token_overlap(a: str | None, b: str | None) -> float:
    if not a or not b:
        return 0.0
    ta = set(re.findall(r"[a-z0-9]+", a.lower()))
    tb = set(re.findall(r"[a-z0-9]+", b.lower()))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / max(len(ta | tb), 1)


def evaluate_batch(
    *,
    queries: list[dict[str, Any]],
    documents: list[dict[str, Any]],
    meetings: list[dict[str, Any]],
    messages: list[dict[str, Any]] | None = None,
    access_rules: dict[str, list[str]] | None = None,
    weights: dict[str, float] | None = None,
) -> dict[str, Any]:
    w = weights or {"valueWeight": 0.4, "rationaleWeight": 0.3, "citationsWeight": 0.3}
    results: list[dict[str, Any]] = []
    scored_count = 0
    total_score = 0.0
    restricted_leaks = 0

    for q in queries:
        res = resolve_query(
            project_id=str(q.get("project_id", "")),
            viewer_role=str(q.get("viewer_role", "Staff")),
            question=str(q.get("question", "")),
            as_of=str(q.get("as_of", "")),
            documents=documents,
            meetings=meetings,
            messages=messages,
            access_rules=access_rules,
        )
        res["query_id"] = q.get("query_id")
        res["question"] = q.get("question")

        # Check optional expected truth columns if provided in validation file
        exp_val = q.get("expected_value")
        exp_rat = q.get("expected_rationale")
        exp_src = q.get("expected_source_ids")
        exp_blocked = q.get("expected_restricted_blocked")

        if exp_val is not None or exp_blocked is not None:
            scored_count += 1
            leaked = bool(exp_blocked) and not res["restricted_blocked"] and (res["value"] is not None or len(res["source_ids"]) > 0)
            if leaked:
                restricted_leaks += 1
                case_score = 0.0
            elif exp_blocked and res["restricted_blocked"]:
                case_score = 1.0
            else:
                v_score = 1.0 if (exp_val and res["value"] and str(exp_val).lower() in res["value"].lower()) else _token_overlap(str(exp_val or ""), res["value"])
                r_score = _token_overlap(str(exp_rat or ""), res["rationale"]) if exp_rat else 1.0
                if exp_src:
                    exp_set = {s.strip() for s in str(exp_src).replace(";", ",").split(",") if s.strip()}
                    got_set = set(res["source_ids"])
                    c_score = len(exp_set & got_set) / max(len(exp_set), 1)
                else:
                    c_score = 1.0 if res["source_ids"] else 0.0
                case_score = (
                    w.get("valueWeight", 0.4) * v_score
                    + w.get("rationaleWeight", 0.3) * r_score
                    + w.get("citationsWeight", 0.3) * c_score
                )
            res["score"] = round(case_score, 4)
            total_score += case_score

        results.append(res)

    return {
        "total_queries": len(results),
        "restricted_blocked_count": sum(1 for r in results if r["restricted_blocked"]),
        "restricted_leaks": restricted_leaks,
        "average_score": round(total_score / scored_count, 4) if scored_count > 0 else None,
        "weights": w,
        "results": results,
    }
