from __future__ import annotations

from datetime import datetime, timezone, timedelta
from typing import Any
import io
import pandas as pd

IST = timezone(timedelta(hours=5, minutes=30))

DEFAULT_ACCESS_RULES = {
    "External": [],
    "Staff": ["Internal"],
    "Manager": ["Internal", "Restricted"],
}


def normalize_col(col: Any) -> str:
    return str(col).strip().lower().replace(" ", "_")


def clean_val(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, float) and pd.isna(val):
        return None
    if pd.isna(val):
        return None
    if isinstance(val, pd.Timestamp):
        return to_ist_iso(val.to_pydatetime())
    if isinstance(val, datetime):
        return to_ist_iso(val)
    text = str(val).strip()
    return text if text != "" else None


def to_ist_iso(dt: datetime | str | None) -> str | None:
    if dt is None:
        return None
    if isinstance(dt, str):
        s = dt.strip()
        if not s:
            return None
        try:
            parsed = datetime.fromisoformat(s.replace("Z", "+00:00"))
        except ValueError:
            parsed = pd.to_datetime(s).to_pydatetime()
    else:
        parsed = dt
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=IST)
    else:
        parsed = parsed.astimezone(IST)
    return parsed.isoformat()


def parse_ist_dt(val: str | datetime | None) -> datetime | None:
    iso = to_ist_iso(val)
    if not iso:
        return None
    return datetime.fromisoformat(iso)


def _df_to_records(df: pd.DataFrame) -> list[dict[str, Any]]:
    df = df.copy()
    df.columns = [normalize_col(c) for c in df.columns]
    records: list[dict[str, Any]] = []
    for _, row in df.iterrows():
        rec = {k: clean_val(v) for k, v in row.items()}
        if any(v is not None for v in rec.values()):
            records.append(rec)
    return records


def parse_workbook_bytes(content: bytes) -> dict[str, Any]:
    """
    Parses an Excel workbook (PS01_Missing_Context.xlsx or JURY_ONLY_Validation.xlsx)
    and auto-segregates People, Departments, Projects, Documents, Messages, Tasks,
    Meetings, Access_Rules, and Evaluation Queries.
    """
    xls = pd.ExcelFile(io.BytesIO(content), engine="openpyxl")
    sheet_map = {s.strip().lower(): s for s in xls.sheet_names}

    def read_sheet(*candidates: str) -> list[dict[str, Any]]:
        for name in candidates:
            actual = sheet_map.get(name.lower())
            if actual:
                df = pd.read_excel(xls, sheet_name=actual)
                return _df_to_records(df)
        return []

    people = read_sheet("People", "Users", "Employees")
    projects = read_sheet("Projects")
    documents = read_sheet("Documents", "Docs")
    messages = read_sheet("Messages", "Chats")
    tasks = read_sheet("Tasks")
    meetings = read_sheet("Meetings")
    access_rules_raw = read_sheet("Access_Rules", "AccessRules")
    queries = read_sheet("Practice_Queries", "Validation_Queries", "Queries", "Validation")

    # Fallback: if a single-sheet query file was uploaded without named sheet
    if not queries and not documents and len(xls.sheet_names) == 1:
        single_records = _df_to_records(pd.read_excel(xls, sheet_name=xls.sheet_names[0]))
        if single_records and "question" in single_records[0]:
            queries = single_records

    # Normalize timestamps on temporal records
    for d in documents:
        d["timestamp"] = to_ist_iso(d.get("timestamp"))
        d["visibility"] = d.get("visibility") or "Internal"
        d["status"] = d.get("status") or "Draft"
    for m in messages:
        m["timestamp"] = to_ist_iso(m.get("timestamp"))
        m["visibility"] = m.get("visibility") or "Internal"
    for t in tasks:
        t["due_date"] = to_ist_iso(t.get("due_date"))
        t["visibility"] = t.get("visibility") or "Internal"
    for mt in meetings:
        mt["timestamp"] = to_ist_iso(mt.get("timestamp"))
        mt["visibility"] = mt.get("visibility") or "Internal"
    for q in queries:
        q["as_of"] = to_ist_iso(q.get("as_of")) or to_ist_iso(datetime.now(IST))

    # Extract unique departments from People.team
    departments = sorted({p["team"] for p in people if p.get("team")})

    # Parse Access Rules
    access_rules: dict[str, list[str]] = dict(DEFAULT_ACCESS_RULES)
    for rule in access_rules_raw:
        role = rule.get("viewer_role")
        allowed_raw = rule.get("allowed_visibility")
        if role:
            if not allowed_raw or str(allowed_raw).lower() == "none":
                access_rules[role] = []
            else:
                parts = [p.strip() for p in str(allowed_raw).replace(",", ";").split(";") if p.strip()]
                access_rules[role] = parts

    # Detect potential conflicts & superseded chains for Review Queue
    doc_by_id = {d["doc_id"]: d for d in documents if d.get("doc_id")}
    superseded_ids = {d["supersedes_doc"] for d in documents if d.get("supersedes_doc")}

    review_items: list[dict[str, Any]] = []
    for p in people:
        review_items.append({
            "entity_type": "PERSON",
            "payload": p,
            "confidence_score": 0.99,
            "conflict_flag": False,
        })
    for dept in departments:
        review_items.append({
            "entity_type": "DEPARTMENT",
            "payload": {"name": dept},
            "confidence_score": 0.99,
            "conflict_flag": False,
        })
    for proj in projects:
        review_items.append({
            "entity_type": "PROJECT",
            "payload": proj,
            "confidence_score": 0.99,
            "conflict_flag": False,
        })
    for doc in documents:
        status = doc.get("status", "Draft")
        is_superseded = doc.get("doc_id") in superseded_ids
        is_conflict = status in ("Unapproved", "Draft") or is_superseded
        conf = 0.97 if status == "Approved" and not is_superseded else (0.78 if status == "Approved" else 0.62)
        if doc.get("supersedes_doc") and doc["supersedes_doc"] not in doc_by_id:
            is_conflict = True
            conf = 0.55
        review_items.append({
            "entity_type": "DOCUMENT",
            "payload": {**doc, "is_superseded": is_superseded},
            "confidence_score": conf,
            "conflict_flag": is_conflict,
        })

    mode = "EVALUATION_ONLY" if (queries and not documents and not people) else (
        "DATASET_AND_QUERIES" if queries else "DATASET_ONLY"
    )

    return {
        "mode": mode,
        "counts": {
            "people": len(people),
            "departments": len(departments),
            "projects": len(projects),
            "documents": len(documents),
            "messages": len(messages),
            "tasks": len(tasks),
            "meetings": len(meetings),
            "queries": len(queries),
        },
        "departments": [{"name": d} for d in departments],
        "people": people,
        "projects": projects,
        "documents": documents,
        "messages": messages,
        "tasks": tasks,
        "meetings": meetings,
        "access_rules": access_rules,
        "queries": queries,
        "review_items": review_items,
    }
