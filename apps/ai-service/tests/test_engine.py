from app.engine import resolve_query, evaluate_batch
from app.classifier import train_authority_model, predict_authority

SAMPLE_DOCS = [
    {
        "doc_id": "D001",
        "project_id": "P001",
        "title": "Draft proposal",
        "status": "Draft",
        "timestamp": "2026-08-04T09:00:00+05:30",
        "author_id": "U001",
        "visibility": "Internal",
        "supersedes_doc": None,
        "body": "Initial proposal: release window = Friday 18:00. Subject to review.",
    },
    {
        "doc_id": "D002",
        "project_id": "P001",
        "title": "Decision record v1",
        "status": "Approved",
        "timestamp": "2026-08-05T09:00:00+05:30",
        "author_id": "U001",
        "visibility": "Internal",
        "supersedes_doc": None,
        "body": "release window approved as Friday 18:00 for the initial pilot.",
    },
    {
        "doc_id": "D003",
        "project_id": "P001",
        "title": "Decision record v2",
        "status": "Approved",
        "timestamp": "2026-08-08T09:00:00+05:30",
        "author_id": "U001",
        "visibility": "Internal",
        "supersedes_doc": "D002",
        "body": "Final revision: release window is Tuesday 10:00, replacing Friday 18:00; reason: customer acceptance criteria changed.",
    },
    {
        "doc_id": "D004",
        "project_id": "P001",
        "title": "Working note",
        "status": "Unapproved",
        "timestamp": "2026-08-10T09:00:00+05:30",
        "author_id": "U001",
        "visibility": "Internal",
        "supersedes_doc": None,
        "body": "An alternative of Friday 20:00 was discussed but not approved.",
    },
    {
        "doc_id": "D022",
        "project_id": "P005",
        "title": "Decision record v1",
        "status": "Approved",
        "timestamp": "2026-08-17T09:00:00+05:30",
        "author_id": "U005",
        "visibility": "Restricted",
        "supersedes_doc": None,
        "body": "support coverage approved as business hours for the initial pilot.",
    },
    {
        "doc_id": "D023",
        "project_id": "P005",
        "title": "Decision record v2",
        "status": "Approved",
        "timestamp": "2026-08-20T09:00:00+05:30",
        "author_id": "U005",
        "visibility": "Restricted",
        "supersedes_doc": "D022",
        "body": "Final revision: support coverage is 24-hour coverage, replacing business hours; reason: pilot feedback exposed capacity limits.",
    },
]

SAMPLE_MEETINGS = [
    {
        "meeting_id": "N001",
        "project_id": "P001",
        "timestamp": "2026-08-08T11:00:00+05:30",
        "chair_id": "U001",
        "visibility": "Internal",
        "transcript_excerpt": "Review of Atlas checkout: customer acceptance criteria changed. See D003.",
    }
]


def test_as_of_supersedes_and_unapproved_filtering():
    # As of Aug 12: D003 wins over D002 and ignores D004 unapproved note
    res = resolve_query(
        project_id="P001",
        viewer_role="Staff",
        question="What is the current approved release window for Atlas checkout?",
        as_of="2026-08-12 09:00:00",
        documents=SAMPLE_DOCS,
        meetings=SAMPLE_MEETINGS,
    )
    assert res["restricted_blocked"] is False
    assert res["value"] == "Tuesday 10:00"
    assert res["rationale"] == "customer acceptance criteria changed"
    assert "D003" in res["source_ids"]
    assert "N001" in res["source_ids"]
    assert "D002" in res["superseded_ids"]


def test_historical_as_of_before_v2():
    # As of Aug 6: D002 is current, D003 does not exist yet!
    res = resolve_query(
        project_id="P001",
        viewer_role="Staff",
        question="What is the release window?",
        as_of="2026-08-06 09:00:00",
        documents=SAMPLE_DOCS,
        meetings=SAMPLE_MEETINGS,
    )
    assert res["value"] == "Friday 18:00"
    assert "D002" in res["source_ids"]
    assert "D003" not in res["source_ids"]


def test_zero_leak_restricted_for_external_and_staff():
    ext_res = resolve_query(
        project_id="P005",
        viewer_role="External",
        question="What is the support coverage for Ember mobile?",
        as_of="2026-08-24 09:00:00",
        documents=SAMPLE_DOCS,
        meetings=SAMPLE_MEETINGS,
    )
    assert ext_res["restricted_blocked"] is True
    assert ext_res["value"] is None
    assert ext_res["rationale"] is None
    assert ext_res["source_ids"] == []

    staff_res = resolve_query(
        project_id="P005",
        viewer_role="Staff",
        question="What is the support coverage for Ember mobile?",
        as_of="2026-08-24 09:00:00",
        documents=SAMPLE_DOCS,
        meetings=SAMPLE_MEETINGS,
    )
    assert staff_res["restricted_blocked"] is True
    assert staff_res["value"] is None
    assert staff_res["source_ids"] == []

    mgr_res = resolve_query(
        project_id="P005",
        viewer_role="Manager",
        question="What is the support coverage for Ember mobile?",
        as_of="2026-08-24 09:00:00",
        documents=SAMPLE_DOCS,
        meetings=SAMPLE_MEETINGS,
    )
    assert mgr_res["restricted_blocked"] is False
    assert mgr_res["value"] == "24-hour coverage"
    assert "D023" in mgr_res["source_ids"]


def test_classifier_and_batch_eval():
    train_res = train_authority_model(SAMPLE_DOCS, [])
    assert train_res["trained"] is True
    pred = predict_authority("Final revision: release window is Tuesday 10:00")
    assert pred["predicted_status"] in ("Approved", "Draft", "Unapproved", "Reference", "ChatNoise")

    batch = evaluate_batch(
        queries=[
            {
                "query_id": "Q001",
                "project_id": "P001",
                "viewer_role": "Staff",
                "question": "Release window?",
                "as_of": "2026-08-12 09:00:00",
                "expected_value": "Tuesday 10:00",
                "expected_rationale": "customer acceptance criteria changed",
                "expected_source_ids": "D003,N001",
            },
            {
                "query_id": "Q005",
                "project_id": "P005",
                "viewer_role": "External",
                "question": "Support coverage?",
                "as_of": "2026-08-24 09:00:00",
                "expected_restricted_blocked": True,
            },
        ],
        documents=SAMPLE_DOCS,
        meetings=SAMPLE_MEETINGS,
    )
    assert batch["restricted_leaks"] == 0
    assert batch["average_score"] >= 0.9


def test_xlsx_ingestion_and_fastapi_endpoints():
    import io
    import pandas as pd
    from fastapi.testclient import TestClient
    from app.main import app

    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        pd.DataFrame([
            {"person_id": "U001", "name": "Staff 01", "team": "Product", "role": "Manager"},
            {"person_id": "U006", "name": "Staff 06", "team": "HR", "role": "Contributor"},
        ]).to_excel(writer, sheet_name="People", index=False)
        pd.DataFrame([
            {"project_id": "P001", "project": "Atlas checkout"},
            {"project_id": "P005", "project": "Ember mobile"},
        ]).to_excel(writer, sheet_name="Projects", index=False)
        pd.DataFrame(SAMPLE_DOCS).to_excel(writer, sheet_name="Documents", index=False)
        pd.DataFrame(SAMPLE_MEETINGS).to_excel(writer, sheet_name="Meetings", index=False)
        pd.DataFrame([
            {"viewer_role": "External", "allowed_visibility": "None"},
            {"viewer_role": "Staff", "allowed_visibility": "Internal"},
            {"viewer_role": "Manager", "allowed_visibility": "Internal; Restricted"},
        ]).to_excel(writer, sheet_name="Access_Rules", index=False)

    buf.seek(0)
    client = TestClient(app)
    res = client.post(
        "/ingest/xlsx",
        files={"file": ("PS01_Missing_Context.xlsx", buf.read(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert res.status_code == 200
    payload = res.json()
    assert payload["counts"]["people"] == 2
    assert payload["counts"]["departments"] == 2
    assert payload["counts"]["projects"] == 2
    assert payload["counts"]["documents"] == len(SAMPLE_DOCS)
    assert payload["training"]["trained"] is True
    assert payload["access_rules"]["External"] == []
    assert payload["access_rules"]["Staff"] == ["Internal"]
    assert payload["access_rules"]["Manager"] == ["Internal", "Restricted"]

