"""HTTP surface of the AI Brain, mounted by ``services/chart_api/app.py``.

All endpoints are advisory and deterministic. None calls a language model,
none touches a strategy lifecycle registry, none places an order.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from services.ai_brain.analysis import AnalysisRefused, analyze
from services.ai_brain.contracts import AnalysisInput
from services.ai_brain.versions import ANALYZER_VERSION, CONTRACT_VERSION

router = APIRouter(prefix="/v1/ai", tags=["ai-brain"])


@router.get("/contract")
async def contract() -> dict[str, Any]:
    """Versions and JSON schemas of the chart-analysis contract (for UI codegen)."""
    from services.ai_brain.contracts import AnalysisOutput

    return {
        "contract_version": CONTRACT_VERSION,
        "analyzer_version": ANALYZER_VERSION,
        "input_schema": AnalysisInput.model_json_schema(),
        "output_schema": AnalysisOutput.model_json_schema(),
    }


@router.post("/analyze")
async def analyze_endpoint(payload: AnalysisInput) -> dict[str, Any]:
    try:
        return analyze(payload).model_dump(mode="json")
    except AnalysisRefused as exc:
        raise HTTPException(status_code=422, detail={"code": exc.code, "message": str(exc)}) from exc
