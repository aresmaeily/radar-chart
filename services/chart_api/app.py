"""Independent RADAR CHART HTTP service.

This application mounts only the chart-facing routers. It does not import the
website shell (``app.main``), authentication, the scheduler, AI-2 generation or
multi-agent runtimes, so the chart workflows keep working when the website is
absent.

The routers themselves are the migrated implementations. No chart maths is
rewritten here; this module only wires transport, governance and health.
"""

from __future__ import annotations

import os
import re
import sys
import time
import uuid
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .data_dir import ensure_runtime_data_dir
from .governance import Gates, assert_safe
from .json_export import install_orjson_shim
from .version import PRODUCT_VERSION

# SEC-009: runtime files (sqlite, market cache) go to the chart data dir
# (CHART_DATA_DIR > RADAR_DATA_DIR > <repo>/var), never into the checksummed
# upstream snapshot. Must happen before any upstream ``app.*`` import.
ensure_runtime_data_dir()
# SEC-006: the verbatim upstream strategy_lab does ``import orjson`` (unfixed
# advisories); bind the stdlib encoder upstream itself moved to (3808ef8).
install_orjson_shim()

REPO_ROOT = Path(__file__).resolve().parents[2]
UPSTREAM_BACKEND = REPO_ROOT / "upstream" / "shekar-saham" / "backend"


def _ensure_upstream_importable() -> None:
    """Import the migrated snapshot as the reference engine package."""
    path = str(UPSTREAM_BACKEND)
    if path not in sys.path:
        sys.path.insert(0, path)


# Every router below comes from the migrated snapshot. The list is explicit on
# purpose: an audit test asserts that no website-only module can appear here.
CHART_ROUTERS: tuple[tuple[str, str], ...] = (
    ("app.api.chart", "router"),
    ("app.api.chart_pro", "router"),
    ("app.api.indicator_api", "router"),
    ("app.api.user_indicator_api", "router"),
    ("app.api.strategy_lab", "router"),
    ("app.api.analyst_api", "router"),
    ("app.api.data_quality_api", "router"),
    ("app.api.alert_ops", "router"),
    ("app.api.analytics", "router"),
    ("app.api.excellent", "router"),
)

FORBIDDEN_MODULES = (
    "app.main",
    "app.api.routes",
    "app.api.auth",
    "app.api.scheduler_api",
    "app.api.ai2_generation_api",
    "app.api.ai_ma_api",
    "app.api.product_loops_api",
    "app.services.internal_scheduler",
    "app.services.multi_agent_runtime",
)


def _cors_origins() -> list[str]:
    """Strict allowlist: explicit http(s) origins only; a wildcard is a startup error."""
    origins = [o.strip() for o in os.getenv("CHART_CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
    for origin in origins:
        if "*" in origin or not re.fullmatch(r"https?://[A-Za-z0-9.\-\[\]:]+", origin):
            raise RuntimeError(f"CORS origin {origin!r} is not an explicit http(s) origin; wildcards are refused")
    return origins


def create_app(include_routers: bool = True) -> FastAPI:
    _ensure_upstream_importable()
    gates = assert_safe(Gates.from_env())
    cors_origins = _cors_origins()
    docs_enabled = os.getenv("CHART_API_DOCS", "0").strip().lower() in {"1", "true", "yes", "on"}  # SEC-010: opt-in

    app = FastAPI(
        title="RADAR CHART API",
        version=PRODUCT_VERSION,
        description="Independent chart API — migrated engines, synthetic/paper data only",
        docs_url="/docs" if docs_enabled else None,
        redoc_url=None,
        openapi_url="/openapi.json",
    )
    app.state.gates = gates

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["X-Request-ID", "Content-Type", "X-API-Key", "X-API-Version"],
        expose_headers=["X-API-Version", "X-Contract-Version", "X-Request-ID", "Retry-After"],
        max_age=600,
    )

    from .v1 import API_VERSION, CONTRACT_VERSION
    from .v1.errors import Refusal, RefusalCode

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next):
        rid = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
        request.state.request_id = rid
        is_v1 = request.url.path.startswith("/v1/") or request.url.path == "/v1"
        asked = request.headers.get("X-API-Version")
        if is_v1 and asked is not None and asked.strip() != API_VERSION:
            refusal = Refusal(RefusalCode.VERSION_UNSUPPORTED, f"API version {asked!r} is not served; supported: {API_VERSION}")
            response = JSONResponse(status_code=refusal.status, content=refusal.body())
        else:
            response = await call_next(request)
        if is_v1:
            response.headers["X-API-Version"] = API_VERSION
            response.headers["X-Contract-Version"] = CONTRACT_VERSION
        response.headers["X-Request-ID"] = rid
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-RADAR-Gates"] = (
            f"ai2={int(gates.ai2_enabled)};sched={int(gates.scheduler_enabled)};"
            f"live={int(gates.live_market_data)};broker={int(gates.broker_orders)}"
        )
        return response

    @app.exception_handler(Refusal)
    async def refusal_handler(request: Request, exc: Refusal):
        return JSONResponse(status_code=exc.status, content=exc.body())

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError):
        safe = [
            {
                "loc": [str(x) for x in err.get("loc", ())],
                "msg": err.get("msg", "invalid input"),
                "type": err.get("type", "validation"),
            }
            for err in exc.errors()
        ]
        if request.url.path.startswith("/v1/"):
            refusal = Refusal(RefusalCode.INVALID_INPUT, "request validation failed", safe)
            return JSONResponse(status_code=refusal.status, content=refusal.body())
        return JSONResponse(status_code=422, content={"detail": safe})

    @app.exception_handler(Exception)
    async def unhandled_error_handler(request: Request, exc: Exception):
        err_id = uuid.uuid4().hex[:8]
        return JSONResponse(
            status_code=500,
            content={"detail": "internal error", "request_id": err_id},
            headers={"X-Request-ID": getattr(request.state, "request_id", err_id)},
        )

    started = time.time()

    @app.get("/health", tags=["ops"])
    async def health() -> dict:
        return {
            "status": "ok",
            "product": "radar-chart",
            "version": PRODUCT_VERSION,
            "uptime_seconds": round(time.time() - started, 3),
            "gates": gates.as_dict(),
            "data_class": "SYNTHETIC_OR_PAPER",
            "website_required": False,
        }

    @app.get("/governance", tags=["ops"])
    async def governance() -> dict:
        return {
            "gates": gates.as_dict(),
            "violations": gates.violations(),
            "trust_rules": {
                "verified_false_implies": "SYNTHETIC_OR_PAPER",
                "user_import_retains": "USER_IMPORTED",
                "verified_provider_history_may_retain": "HISTORICAL",
                "automatic_upgrade": False,
            },
            "forbidden_modules": list(FORBIDDEN_MODULES),
        }

    from .routes import router as product_router

    app.include_router(product_router)
    app.include_router(__import__("services.ai_brain.api", fromlist=["router"]).router)  # AGENT5: AI Brain /v1/ai (only Agent 5 edit here)

    from .v1.router import router as v1_router

    app.include_router(v1_router)

    if include_routers:
        import importlib

        for module_name, attr in CHART_ROUTERS:
            module = importlib.import_module(module_name)
            app.include_router(getattr(module, attr))

    # Agent 8 security middleware (pure ASGI). Added last = outermost.
    from .security_middleware import (
        BodyLimitMiddleware,
        MigratedMutationGuardMiddleware,
        OpsGuardMiddleware,
        RateLimitMiddleware,
        SecurityHeadersMiddleware,
    )

    app.add_middleware(MigratedMutationGuardMiddleware)  # SEC-W4-001/002
    app.add_middleware(OpsGuardMiddleware)
    app.add_middleware(BodyLimitMiddleware)
    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)

    return app


app = create_app()


__all__ = ["app", "create_app", "CHART_ROUTERS", "FORBIDDEN_MODULES"]
