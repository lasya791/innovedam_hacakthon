from __future__ import annotations

from collections import deque
from typing import Any
import io
import pandas as pd

from .parser import clean_val, normalize_col, to_ist_iso


def _read_records(xls: pd.ExcelFile, sheet_map: dict[str, str], name: str) -> list[dict[str, Any]]:
    actual = sheet_map.get(name.lower())
    if not actual:
        return []
    df = pd.read_excel(xls, sheet_name=actual)
    df.columns = [normalize_col(c) for c in df.columns]
    rows: list[dict[str, Any]] = []
    for _, row in df.iterrows():
        rec = {k: clean_val(v) for k, v in row.items()}
        if any(v is not None for v in rec.values()):
            rows.append(rec)
    return rows


def parse_ripple_workbook(content: bytes) -> dict[str, Any]:
    xls = pd.ExcelFile(io.BytesIO(content), engine="openpyxl")
    sheet_map = {s.strip().lower(): s for s in xls.sheet_names}

    employees = _read_records(xls, sheet_map, "Employees")
    work_items = _read_records(xls, sheet_map, "Work_Items")
    dependencies = _read_records(xls, sheet_map, "Dependencies")
    decisions = _read_records(xls, sheet_map, "Decisions")
    rules = _read_records(xls, sheet_map, "Rules")

    # Fallback: single-sheet unseen decisions workbook
    if not decisions and len(xls.sheet_names) == 1:
        single = _read_records(xls, sheet_map, xls.sheet_names[0])
        if single and "decision_id" in single[0]:
            decisions = single

    for d in decisions:
        d["timestamp"] = to_ist_iso(d.get("timestamp"))
        d["visibility"] = d.get("visibility") or "Internal"
        d["status"] = d.get("status") or "Draft"

    for w in work_items:
        w["visibility"] = w.get("visibility") or "Internal"
        w["status"] = w.get("status") or "Open"

    incremental_decisions_only = bool(decisions) and not employees and not work_items and not dependencies

    return {
        "incremental_decisions_only": incremental_decisions_only,
        "counts": {
            "employees": len(employees),
            "work_items": len(work_items),
            "dependencies": len(dependencies),
            "decisions": len(decisions),
            "rules": len(rules),
        },
        "employees": employees,
        "work_items": work_items,
        "dependencies": dependencies,
        "decisions": decisions,
        "rules": rules,
    }


def _directive(decision_type: str, is_reversal: bool) -> str:
    if is_reversal:
        return "halt prior adjustments, restore baseline scope, and confirm rollback readiness"
    t = (decision_type or "").lower()
    if "budget" in t:
        return "reassess resource allocation and adjust delivery scope"
    if "reschedule" in t:
        return "re-sequence milestone dates and update downstream commitments"
    if "cancel" in t:
        return "halt active work, close obligations, and notify dependent partners"
    if "suspend" in t:
        return "pause execution immediately and preserve current handoff state"
    if "scope" in t:
        return "review updated deliverable specifications and capacity"
    return "apply the updated operational instruction"


def _safe_action_context(decision: dict[str, Any], is_reversal: bool) -> str:
    dtype = decision.get("decision_type", "Decision")
    prog = decision.get("program_id", "")
    directive = _directive(dtype, is_reversal)
    if is_reversal:
        return f"[Confidential Context Redacted] Prior {dtype.lower()} for {prog} has been reversed. Please {directive}."
    return f"[Confidential Context Redacted] Approved {dtype} impacts {prog}. Please {directive} without disclosing restricted details."


def _tailored_message(
    decision: dict[str, Any],
    is_reversal: bool,
    needs_redaction: bool,
    work_items: list[dict[str, Any]],
) -> str:
    dtype = decision.get("decision_type", "Decision")
    prog = decision.get("program_id", "")
    directive = _directive(dtype, is_reversal)
    parts = []
    for w in work_items:
        d = w.get("depth", 0)
        kind = "direct root" if d == 0 else (f"direct dependent of {w.get('via_work_id')}" if d == 1 else f"indirect impact via {w.get('via_work_id')}")
        due = f", due {w['due_date']}" if w.get("due_date") else ""
        parts.append(f"{w['work_id']} ({w['deliverable']}, {kind}{due})")
    summary = "; ".join(parts)

    if needs_redaction:
        return f"[Confidential Context Redacted] {dtype} on {prog} affects your open deliverables: {summary}. Action required: {directive}. Restricted rationale omitted per R4."

    rev_note = f"Reversal of {decision.get('reverses_id')}: " if is_reversal else ""
    return f"{decision.get('decision_id')} ({prog}) — {rev_note}{decision.get('decision_text', '')} | Your affected work: {summary}. Action: {directive}."


def analyze_decision_ripple(
    *,
    decision_id: str,
    decisions: list[dict[str, Any]],
    work_items: list[dict[str, Any]],
    dependencies: list[dict[str, Any]],
    employees: list[dict[str, Any]],
    viewer_clearance: str = "Confidential",
) -> dict[str, Any]:
    dec_by_id = {d["decision_id"]: d for d in decisions if d.get("decision_id")}
    decision = dec_by_id.get(decision_id)
    if not decision:
        raise KeyError(f"Decision {decision_id} not found")

    reversed_by = next(
        (
            d.get("decision_id")
            for d in decisions
            if d.get("status") == "Approved"
            and (d.get("decision_type") == "Reverse" or bool(d.get("reverses_id")))
            and d.get("reverses_id") == decision_id
        ),
        None,
    )

    emp_by_id = {e["employee_id"]: e for e in employees if e.get("employee_id")}
    work_by_id = {w["work_id"]: w for w in work_items if w.get("work_id")}

    adj: dict[str, list[str]] = {}
    for dep in dependencies:
        pre = dep.get("prerequisite_work_id")
        nxt = dep.get("dependent_work_id")
        if pre and nxt:
            adj.setdefault(pre, []).append(nxt)

    is_reversal = (decision.get("decision_type") == "Reverse") or bool(decision.get("reverses_id"))
    target_decision = dec_by_id.get(decision.get("reverses_id") or "") if is_reversal else None
    root_work_id = (target_decision or decision).get("root_work_id")
    is_approved = decision.get("status") == "Approved"

    affected_work: list[dict[str, Any]] = []
    visited: set[str] = set()
    if root_work_id and root_work_id in work_by_id:
        queue: deque[tuple[str, int, str | None]] = deque([(root_work_id, 0, None)])
        visited.add(root_work_id)
        while queue:
            wid, depth, via = queue.popleft()
            w = work_by_id[wid]
            affected_work.append({**w, "depth": depth, "via_work_id": via})
            for nxt in adj.get(wid, []):
                if nxt not in visited and nxt in work_by_id:
                    visited.add(nxt)
                    queue.append((nxt, depth + 1, wid))

    dec_is_confidential = decision.get("visibility") == "Confidential"
    viewer_redacted = dec_is_confidential and viewer_clearance != "Confidential"

    owner_items_map: dict[str, dict[str, Any]] = {}
    closed_skipped: list[dict[str, Any]] = []

    for w in affected_work:
        hide_work = viewer_clearance != "Confidential" and w.get("visibility") == "Confidential"
        visible_deliverable = "[Confidential Deliverable]" if hide_work else w.get("deliverable")

        if w.get("status") != "Open":
            closed_skipped.append({
                "work_id": w["work_id"],
                "owner_id": w.get("owner_id"),
                "deliverable": visible_deliverable,
                "reason": "Closed work traversed for dependencies; owner not notified for closed item (R3)",
            })
            continue

        if not is_approved:
            continue

        owner_id = w.get("owner_id")
        if not owner_id:
            continue

        emp = emp_by_id.get(owner_id, {})
        if owner_id not in owner_items_map:
            owner_items_map[owner_id] = {
                "emp": emp,
                "team": emp.get("team") or w.get("team"),
                "work_items": [],
            }

        owner_items_map[owner_id]["work_items"].append({
            "work_id": w["work_id"],
            "deliverable": visible_deliverable,
            "due_date": w.get("due_date"),
            "depth": w.get("depth"),
            "via_work_id": w.get("via_work_id"),
            "visibility": w.get("visibility"),
        })

    notified_list = []
    for owner_id, info in sorted(owner_items_map.items()):
        emp = info["emp"]
        emp_clearance = emp.get("clearance", "Internal")
        needs_redaction = dec_is_confidential and emp_clearance != "Confidential"
        safe_msg = _tailored_message(
            decision=decision,
            is_reversal=is_reversal,
            needs_redaction=(needs_redaction or viewer_redacted),
            work_items=info["work_items"],
        )
        notified_list.append({
            "employee_id": owner_id,
            "team": info["team"],
            "role": emp.get("role", "Specialist"),
            "manager_id": emp.get("manager_id"),
            "clearance": emp_clearance,
            "redacted": needs_redaction,
            "safe_message": safe_msg,
            "action_type": "WITHDRAW_AND_REVIEW" if is_reversal else "COORDINATE_ACTION",
            "work_items": info["work_items"],
        })

    visible_affected_work = []
    for w in affected_work:
        if viewer_clearance != "Confidential" and w.get("visibility") == "Confidential":
            visible_affected_work.append({
                "work_id": w["work_id"],
                "program_id": w["program_id"],
                "deliverable": "[Confidential Deliverable]",
                "owner_id": w["owner_id"],
                "team": w["team"],
                "status": w["status"],
                "due_date": w.get("due_date"),
                "visibility": "Confidential",
                "depth": w["depth"],
                "via_work_id": w["via_work_id"],
                "redacted": True,
            })
        else:
            visible_affected_work.append({**w, "redacted": False})

    return {
        "decision_id": decision.get("decision_id"),
        "program_id": decision.get("program_id"),
        "timestamp": decision.get("timestamp"),
        "decision_type": decision.get("decision_type"),
        "status": decision.get("status"),
        "visibility": decision.get("visibility"),
        "reverses_id": decision.get("reverses_id"),
        "reversed_by_decision_id": reversed_by,
        "root_work_id": root_work_id,
        "triggers_actions": is_approved,
        "is_reversal": is_reversal,
        "viewer_clearance": viewer_clearance,
        "redacted_for_viewer": viewer_redacted,
        "display_text": (
            _safe_action_context(decision, is_reversal)
            if viewer_redacted
            else decision.get("decision_text")
        ),
        "direct_work_ids": [w["work_id"] for w in visible_affected_work if w["depth"] == 0],
        "direct_dependent_ids": [w["work_id"] for w in visible_affected_work if w["depth"] == 1],
        "indirect_work_ids": [w["work_id"] for w in visible_affected_work if w["depth"] >= 2],
        "affected_work_count": len(visible_affected_work),
        "affected_work_items": visible_affected_work,
        "closed_traversed_count": len(closed_skipped),
        "closed_traversed": closed_skipped,
        "notified_stakeholders_count": len(notified_list),
        "unrelated_employees_count": max(0, len(employees) - len(notified_list)),
        "notified_stakeholders": notified_list,
    }
