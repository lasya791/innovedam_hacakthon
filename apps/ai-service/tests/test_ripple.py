from pathlib import Path
from app.ripple import parse_ripple_workbook, analyze_decision_ripple

PS02_PATH = Path("/Users/lasya/Library/Containers/net.whatsapp.WhatsApp/Data/tmp/documents/D3866F40-2128-4DEC-A8E2-4532A290462A/PS02_Ripple_Effect.xlsx")


def _sample_data():
    employees = [
        {"employee_id": "E003", "team": "Product", "role": "Associate", "manager_id": "E001", "clearance": "Internal"},
        {"employee_id": "E006", "team": "Engineering", "role": "Associate", "manager_id": "E004", "clearance": "Internal"},
        {"employee_id": "E012", "team": "Marketing", "role": "Associate", "manager_id": "E010", "clearance": "Internal"},
        {"employee_id": "E029", "team": "Security", "role": "Specialist", "manager_id": "E028", "clearance": "Confidential"},
    ]
    work_items = [
        {"work_id": "W002", "program_id": "P001", "deliverable": "Build", "owner_id": "E006", "team": "Engineering", "status": "Open", "visibility": "Internal"},
        {"work_id": "W003", "program_id": "P001", "deliverable": "QA", "owner_id": "E006", "team": "Engineering", "status": "Closed", "visibility": "Internal"},
        {"work_id": "W009", "program_id": "P001", "deliverable": "Delivery", "owner_id": "E012", "team": "Marketing", "status": "Open", "visibility": "Internal"},
        {"work_id": "W010", "program_id": "P001", "deliverable": "Security review", "owner_id": "E029", "team": "Security", "status": "Open", "visibility": "Confidential"},
    ]
    dependencies = [
        {"dependent_work_id": "W003", "prerequisite_work_id": "W002", "relationship": "requires"},
        {"dependent_work_id": "W009", "prerequisite_work_id": "W003", "relationship": "requires"},
        {"dependent_work_id": "W010", "prerequisite_work_id": "W002", "relationship": "requires"},
    ]
    decisions = [
        {
            "decision_id": "B001",
            "timestamp": "2026-09-20T10:00:00+05:30",
            "program_id": "P001",
            "root_work_id": "W002",
            "decider_id": "E006",
            "decision_type": "Budget revision",
            "status": "Approved",
            "visibility": "Confidential",
            "reverses_id": None,
            "decision_text": "Secret budget cut of 30% on P001 Build.",
        },
        {
            "decision_id": "B009",
            "timestamp": "2026-09-23T09:00:00+05:30",
            "program_id": "P001",
            "root_work_id": "W002",
            "decider_id": "E003",
            "decision_type": "Reschedule",
            "status": "Draft",
            "visibility": "Internal",
            "reverses_id": None,
            "decision_text": "Draft reschedule.",
        },
        {
            "decision_id": "B010",
            "timestamp": "2026-09-24T09:00:00+05:30",
            "program_id": "P001",
            "root_work_id": "W002",
            "decider_id": "E006",
            "decision_type": "Reverse",
            "status": "Approved",
            "visibility": "Confidential",
            "reverses_id": "B001",
            "decision_text": "Reverse B001 and restore original budget.",
        },
    ]
    return employees, work_items, dependencies, decisions


def test_rules_r1_to_r5():
    employees, work_items, dependencies, decisions = _sample_data()

    # R1: Draft does not trigger actions
    draft = analyze_decision_ripple(
        decision_id="B009",
        decisions=decisions,
        work_items=work_items,
        dependencies=dependencies,
        employees=employees,
    )
    assert draft["triggers_actions"] is False
    assert draft["notified_stakeholders_count"] == 0

    # R2, R3, R4: Approved Confidential decision traverses Closed W003 to Open W009,
    # notifies distinct owners E006, E012, E029, and redacts text for Internal clearance E006 & E012
    approved = analyze_decision_ripple(
        decision_id="B001",
        decisions=decisions,
        work_items=work_items,
        dependencies=dependencies,
        employees=employees,
        viewer_clearance="Internal",
    )
    assert approved["triggers_actions"] is True
    assert approved["redacted_for_viewer"] is True
    assert "Secret budget cut" not in approved["display_text"]
    assert approved["affected_work_count"] == 4  # W002, W003(closed), W009, W010
    assert approved["closed_traversed_count"] == 1
    by_emp = {s["employee_id"]: s for s in approved["notified_stakeholders"]}
    assert set(by_emp.keys()) == {"E006", "E012", "E029"}
    assert by_emp["E006"]["redacted"] is True
    assert "Secret budget cut" not in by_emp["E006"]["safe_message"]
    # Internal viewer must NOT see confidential decision_text inside E029's preview
    assert by_emp["E029"]["redacted"] is False
    assert "Secret budget cut" not in by_emp["E029"]["safe_message"]
    assert by_emp["E029"]["work_items"][0]["deliverable"] == "[Confidential Deliverable]"

    # Confidential viewer sees full E029 message
    conf = analyze_decision_ripple(
        decision_id="B001",
        decisions=decisions,
        work_items=work_items,
        dependencies=dependencies,
        employees=employees,
        viewer_clearance="Confidential",
    )
    by_emp_conf = {s["employee_id"]: s for s in conf["notified_stakeholders"]}
    assert "Secret budget cut" in by_emp_conf["E029"]["safe_message"]
    assert by_emp_conf["E029"]["work_items"][0]["deliverable"] == "Security review"

    # R5: Reversal B010 uses B001's scope with WITHDRAW_AND_REVIEW action
    rev = analyze_decision_ripple(
        decision_id="B010",
        decisions=decisions,
        work_items=work_items,
        dependencies=dependencies,
        employees=employees,
        viewer_clearance="Confidential",
    )
    assert rev["is_reversal"] is True
    assert rev["notified_stakeholders_count"] == 3
    assert all(s["action_type"] == "WITHDRAW_AND_REVIEW" for s in rev["notified_stakeholders"])


def test_real_ps02_workbook_if_present():
    if not PS02_PATH.exists():
        return
    parsed = parse_ripple_workbook(PS02_PATH.read_bytes())
    assert parsed["counts"]["employees"] == 30
    assert parsed["counts"]["work_items"] == 120
    assert parsed["counts"]["dependencies"] == 132
    assert parsed["counts"]["decisions"] == 60

    # Check B008 (Confidential Suspend on P008) & B010 (Reverse of B008)
    b008 = analyze_decision_ripple(
        decision_id="B008",
        decisions=parsed["decisions"],
        work_items=parsed["work_items"],
        dependencies=parsed["dependencies"],
        employees=parsed["employees"],
        viewer_clearance="Internal",
    )
    b010 = analyze_decision_ripple(
        decision_id="B010",
        decisions=parsed["decisions"],
        work_items=parsed["work_items"],
        dependencies=parsed["dependencies"],
        employees=parsed["employees"],
        viewer_clearance="Confidential",
    )
    assert b008["redacted_for_viewer"] is True
    assert b010["is_reversal"] is True
    assert b010["affected_work_count"] == b008["affected_work_count"]


def test_ps02_format_synthetic_workbook_and_incremental_unseen():
    from io import BytesIO
    import openpyxl

    # 1. Build a full 6-sheet PS02_Ripple_Effect.xlsx format workbook
    wb_full = openpyxl.Workbook()
    ws_readme = wb_full.active
    ws_readme.title = "Readme"
    ws_readme.append(["Problem", "PS02_The_Ripple_Effect_Synthetic"])
    ws_readme.append(["Version", "1.0"])

    ws_emp = wb_full.create_sheet("Employees")
    ws_emp.append(["employee_id", "team", "role", "manager_id", "clearance"])
    emp_rows = [
        ["E101", "Product", "Lead", None, "Confidential"],
        ["E102", "Engineering", "Staff", "E101", "Internal"],
        ["E103", "Marketing", "Manager", "E101", "Internal"],
        ["E104", "Sales", "Rep", "E103", "Internal"],
        ["E105", "Finance", "Analyst", "E101", "Confidential"],
        ["E106", "Legal", "Counsel", "E101", "Internal"],  # Unrelated employee
    ]
    for r in emp_rows:
        ws_emp.append(r)

    ws_work = wb_full.create_sheet("Work_Items")
    ws_work.append(["work_id", "program_id", "deliverable", "owner_id", "team", "status", "due_date", "visibility"])
    work_rows = [
        ["W101", "P010", "Core API Launch", "E102", "Engineering", "Open", "2026-10-10", "Internal"],
        ["W102", "P010", "Load Test Signoff", "E102", "Engineering", "Closed", "2026-10-12", "Internal"],
        ["W103", "P010", "Campaign Assets", "E103", "Marketing", "Open", "2026-10-14", "Internal"],
        ["W104", "P010", "Enterprise Pitch", "E104", "Sales", "Open", "2026-10-18", "Internal"],
        ["W105", "P010", "Budget Audit", "E105", "Finance", "Open", "2026-10-20", "Confidential"],
        ["W106", "P020", "Unrelated Contract", "E106", "Legal", "Open", "2026-10-25", "Internal"],
    ]
    for r in work_rows:
        ws_work.append(r)

    ws_dep = wb_full.create_sheet("Dependencies")
    ws_dep.append(["dependent_work_id", "prerequisite_work_id", "relationship"])
    dep_rows = [
        ["W102", "W101", "requires"],  # W102 (Closed) -> L1
        ["W103", "W101", "requires"],  # W103 (Open) -> L1
        ["W104", "W103", "requires"],  # W104 (Open) -> L2 Indirect
        ["W105", "W102", "requires"],  # W105 (Open, Confidential) -> L2 Indirect through Closed W102
    ]
    for r in dep_rows:
        ws_dep.append(r)

    ws_dec = wb_full.create_sheet("Decisions")
    ws_dec.append(["decision_id", "timestamp", "program_id", "root_work_id", "decider_id", "decision_type", "status", "visibility", "reverses_id", "decision_text"])
    ws_dec.append(["B901", "2026-10-01T09:00:00+05:30", "P010", "W101", "E101", "Delay", "Approved", "Confidential", None, "Confidential vendor cost overrun forces 2-week API slip."])
    ws_dec.append(["B902", "2026-10-02T10:00:00+05:30", "P010", "W101", "E101", "Reschedule", "Draft", "Internal", None, "Draft speculative schedule change."])

    ws_rules = wb_full.create_sheet("Rules")
    ws_rules.append(["rule", "description"])
    ws_rules.append(["R1", "Only Approved decisions trigger operational actions; Draft decisions stay inert."])

    buf_full = BytesIO()
    wb_full.save(buf_full)
    parsed_full = parse_ripple_workbook(buf_full.getvalue())
    assert parsed_full["incremental_decisions_only"] is False
    assert parsed_full["counts"] == {"employees": 6, "work_items": 6, "dependencies": 4, "decisions": 2, "rules": 1}

    # Check Direct vs Indirect vs Unrelated on B901
    res_internal = analyze_decision_ripple(
        decision_id="B901",
        decisions=parsed_full["decisions"],
        work_items=parsed_full["work_items"],
        dependencies=parsed_full["dependencies"],
        employees=parsed_full["employees"],
        viewer_clearance="Internal",
    )
    assert res_internal["direct_work_ids"] == ["W101"]
    assert res_internal["direct_dependent_ids"] == ["W102", "W103"]
    assert set(res_internal["indirect_work_ids"]) == {"W104", "W105"}
    assert res_internal["unrelated_employees_count"] == 2  # E101 and unrelated E106 spared
    by_emp = {s["employee_id"]: s for s in res_internal["notified_stakeholders"]}
    assert set(by_emp.keys()) == {"E102", "E103", "E104", "E105"}
    assert "E106" not in by_emp
    assert "Confidential vendor cost overrun" not in by_emp["E102"]["safe_message"]
    assert "Campaign Assets" in by_emp["E103"]["safe_message"]
    assert "direct dependent of W101" in by_emp["E103"]["safe_message"]
    assert "indirect impact via W103" in by_emp["E104"]["safe_message"]

    # 2. Build a single-sheet Unseen Jury PS02 Decisions workbook (e.g., incremental reversal + 11 unseen decisions)
    wb_unseen = openpyxl.Workbook()
    ws_u = wb_unseen.active
    ws_u.title = "Decisions"
    ws_u.append(["decision_id", "timestamp", "program_id", "root_work_id", "decider_id", "decision_type", "status", "visibility", "reverses_id", "decision_text"])
    ws_u.append(["B903", "2026-10-03T11:00:00+05:30", "P010", "W101", "E101", "Reverse", "Approved", "Confidential", "B901", "Reverse B901: vendor funding restored; resume W101."])

    buf_unseen = BytesIO()
    wb_unseen.save(buf_unseen)
    parsed_unseen = parse_ripple_workbook(buf_unseen.getvalue())
    assert parsed_unseen["incremental_decisions_only"] is True
    assert parsed_unseen["counts"] == {"employees": 0, "work_items": 0, "dependencies": 0, "decisions": 1, "rules": 0}

    merged_decisions = parsed_full["decisions"] + parsed_unseen["decisions"]
    b901_after_rev = analyze_decision_ripple(
        decision_id="B901",
        decisions=merged_decisions,
        work_items=parsed_full["work_items"],
        dependencies=parsed_full["dependencies"],
        employees=parsed_full["employees"],
        viewer_clearance="Confidential",
    )
    assert b901_after_rev["reversed_by_decision_id"] == "B903"

    b903_rev = analyze_decision_ripple(
        decision_id="B903",
        decisions=merged_decisions,
        work_items=parsed_full["work_items"],
        dependencies=parsed_full["dependencies"],
        employees=parsed_full["employees"],
        viewer_clearance="Confidential",
    )
    assert b903_rev["is_reversal"] is True
    assert b903_rev["reverses_id"] == "B901"
    assert set(s["employee_id"] for s in b903_rev["notified_stakeholders"]) == {"E102", "E103", "E104", "E105"}

