from __future__ import annotations

from typing import Any
from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .parser import parse_workbook_bytes
from .classifier import train_authority_model, predict_authority
from .engine import resolve_query, evaluate_batch
from .ripple import parse_ripple_workbook, analyze_decision_ripple

app = FastAPI(title="Nexus AI & Knowledge Engine", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class QueryRequest(BaseModel):
    project_id: str
    viewer_role: str
    question: str
    as_of: str
    documents: list[dict[str, Any]]
    meetings: list[dict[str, Any]] = []
    messages: list[dict[str, Any]] = []
    access_rules: dict[str, list[str]] | None = None


class BatchEvalRequest(BaseModel):
    queries: list[dict[str, Any]]
    documents: list[dict[str, Any]]
    meetings: list[dict[str, Any]] = []
    messages: list[dict[str, Any]] = []
    access_rules: dict[str, list[str]] | None = None
    weights: dict[str, float] | None = None


class TrainRequest(BaseModel):
    documents: list[dict[str, Any]]
    messages: list[dict[str, Any]] = []


class PredictRequest(BaseModel):
    text: str


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "nexus-ai-service"}


@app.post("/ingest/xlsx")
async def ingest_xlsx(file: UploadFile = File(...)) -> dict[str, Any]:
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Please upload a valid .xlsx Excel workbook.")
    content = await file.read()
    parsed = parse_workbook_bytes(content)

    # Auto-train authority classifier whenever a dataset with documents is uploaded
    training_summary = None
    if parsed["documents"]:
        training_summary = train_authority_model(parsed["documents"], parsed["messages"])

    return {
        **parsed,
        "training": training_summary,
    }


@app.post("/train")
def train_model(req: TrainRequest) -> dict[str, Any]:
    return train_authority_model(req.documents, req.messages)


@app.post("/predict")
def predict(req: PredictRequest) -> dict[str, Any]:
    return predict_authority(req.text)


@app.post("/query")
def query_knowledge(req: QueryRequest) -> dict[str, Any]:
    return resolve_query(
        project_id=req.project_id,
        viewer_role=req.viewer_role,
        question=req.question,
        as_of=req.as_of,
        documents=req.documents,
        meetings=req.meetings,
        messages=req.messages,
        access_rules=req.access_rules,
    )


@app.post("/evaluate/batch")
def batch_evaluate(req: BatchEvalRequest) -> dict[str, Any]:
    return evaluate_batch(
        queries=req.queries,
        documents=req.documents,
        meetings=req.meetings,
        messages=req.messages,
        access_rules=req.access_rules,
        weights=req.weights,
    )


class RippleAnalyzeRequest(BaseModel):
    decision_id: str
    decisions: list[dict[str, Any]]
    work_items: list[dict[str, Any]]
    dependencies: list[dict[str, Any]]
    employees: list[dict[str, Any]]
    viewer_clearance: str = "Confidential"


@app.post("/ripple/ingest")
async def ingest_ripple(file: UploadFile = File(...)) -> dict[str, Any]:
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Please upload a valid .xlsx Excel workbook.")
    content = await file.read()
    return parse_ripple_workbook(content)


@app.post("/ripple/analyze")
def analyze_ripple(req: RippleAnalyzeRequest) -> dict[str, Any]:
    try:
        return analyze_decision_ripple(
            decision_id=req.decision_id,
            decisions=req.decisions,
            work_items=req.work_items,
            dependencies=req.dependencies,
            employees=req.employees,
            viewer_clearance=req.viewer_clearance,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
