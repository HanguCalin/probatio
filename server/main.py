"""Probatio API (contracts/README.md §1). Run: uvicorn main:app --reload   ·   Try it: http://localhost:8000/docs"""

import logging
import random
import secrets
import uuid
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

import passkeys
from config import Settings, get_settings
from models import (
    CreateSessionRequest, CreateSessionResponse, FinishRequest, FinishResponse, Health,
    LeaderboardEntry, OkResponse, ResultsRequest, SignalsRequest, TrapConfig,
)
from plans import DEVICE_TESTS, make_plan, new_pursuit_seed
from scoring import ScoreInput, score
from sessions import get_cfg, get_store, load_session
from store import MemoryStore, SessionRecord, Store, good_history
from traps import draw_traps

log = logging.getLogger("probatio")


def make_store(cfg: Settings) -> Store:
    if cfg.has_database:
        from pg_store import PgStore
        return PgStore(cfg.database_url)
    log.warning("DATABASE_URL not set: using the in-memory store (data is lost on restart)")
    return MemoryStore()


def create_app(cfg: Settings | None = None, store: Store | None = None) -> FastAPI:
    cfg = cfg or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings = cfg
        app.state.store = store or make_store(cfg)
        yield
        close = getattr(app.state.store, "close", None)
        if close and store is None:  # only close stores this app created
            close()

    app = FastAPI(title="Probatio API", version="0.1.0", lifespan=lifespan,
                  description="Errare humanum est. Server-random tests in, one explainable humanness score out.")
    app.add_middleware(CORSMiddleware, allow_origins=cfg.cors_origin_list, allow_credentials=True,
                       allow_methods=["*"], allow_headers=["*"])
    app.include_router(passkeys.router)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Don't echo the submitted input back: it may hold NaN (not JSON-encodable) or an agent's payload.
        detail = [{"type": e["type"], "loc": list(e["loc"]), "msg": e["msg"]} for e in exc.errors()]
        return JSONResponse({"detail": detail}, status_code=422)

    @app.get("/health", response_model=Health, tags=["meta"])
    def health() -> Health:
        return Health()

    @app.post("/sessions", response_model=CreateSessionResponse, response_model_exclude_none=True, tags=["sessions"])
    def create_session(body: CreateSessionRequest, store: Store = Depends(get_store),
                       cfg: Settings = Depends(get_cfg)) -> CreateSessionResponse:
        rng = random.SystemRandom()
        returning = False
        claimed = body.credential_id if body.credential_id and store.get_device(body.credential_id) else None
        if claimed:
            returning = good_history(store.device_history(claimed))
        plan = make_plan(rng, returning_device=returning, device=body.device)
        traps = draw_traps(rng)
        stored_plan = [s.model_dump() for s in plan]
        for step in stored_plan:  # the seed is stored, never sent
            if step["test"] == "pursuit":
                step["params"]["seed"] = new_pursuit_seed(rng)
        sid = uuid.uuid4()
        rec = SessionRecord(
            id=str(sid),
            nonce=secrets.token_urlsafe(24),
            trigger=body.trigger,
            risk=body.risk,
            nickname=body.nickname or f"Subject-{sid.hex[:4].upper()}",
            plan=stored_plan,
            traps=[t.model_dump(exclude_none=True) for t in traps],
            actor=body.actor if cfg.calibration_mode else None,
            claimed_credential_id=claimed,  # unknown/stale ids are ignored, never a lock-out
            returning_device=returning,
            # Only a plan that was actually shortened needs the device's passkey (a phone plan is already 2 tests).
            requires_passkey=len(plan) < len(DEVICE_TESTS[body.device]),
        )
        store.create_session(rec)
        return CreateSessionResponse(session_id=rec.id, nonce=rec.nonce, plan=plan, traps=[t.public() for t in traps])

    @app.post("/sessions/{session_id}/results", response_model=OkResponse, tags=["sessions"])
    def post_results(session_id: str, body: ResultsRequest, store: Store = Depends(get_store),
                     cfg: Settings = Depends(get_cfg)) -> OkResponse:
        rec = load_session(store, cfg, session_id, body.nonce)
        if body.test not in {s["test"] for s in rec.plan}:
            raise HTTPException(400, f"{body.test} is not in this session's plan")
        if not store.add_result(rec.id, body.test, body.features, body.client_duration_ms):
            raise HTTPException(409, f"{body.test} result already submitted, or the session is finished")
        return OkResponse()

    @app.post("/sessions/{session_id}/signals", response_model=OkResponse, tags=["sessions"])
    def post_signals(session_id: str, body: SignalsRequest, store: Store = Depends(get_store),
                     cfg: Settings = Depends(get_cfg)) -> OkResponse:
        rec = load_session(store, cfg, session_id, body.nonce)
        store.set_signals(rec.id, body.passive, body.trap_fields)
        return OkResponse()

    @app.post("/sessions/{session_id}/finish", response_model=FinishResponse, tags=["sessions"])
    def finish(session_id: str, body: FinishRequest, store: Store = Depends(get_store),
               cfg: Settings = Depends(get_cfg)) -> FinishResponse:
        rec = load_session(store, cfg, session_id, body.nonce, open_only=False)
        # Re-scored on every call: results and signals are closed after the first finish, so only a
        # later passkey step-up can change the outcome. Same inputs give the same answer (idempotent).
        out = score(ScoreInput(
            risk=rec.risk,  # type: ignore[arg-type]
            planned_tests=[s["test"] for s in rec.plan],
            results=rec.results,
            passive=rec.passive or {},
            trap_fields=rec.trap_fields,
            traps=[TrapConfig.model_validate(t) for t in rec.traps],
            # A claimed device must be the one that signed in; otherwise any earlier passkey would do.
            passkey_signed_in=rec.passkey_signed_in
            and (rec.claimed_credential_id is None or rec.credential_id == rec.claimed_credential_id),
            returning_verified=rec.returning_device and rec.passkey_signed_in
            and rec.credential_id == rec.claimed_credential_id,
            requires_passkey=rec.requires_passkey,
        ))
        decision = {"humanness": out.humanness, "decision": out.decision,
                    "families": out.families, "reasons": out.reasons}
        store.finish(rec.id, decision)
        return FinishResponse(**decision)

    @app.get("/leaderboard", response_model=list[LeaderboardEntry], tags=["stage"])
    def leaderboard(limit: int = Query(20, ge=1, le=100), store: Store = Depends(get_store)) -> list[dict[str, Any]]:
        return store.leaderboard(limit)

    return app


app = create_app()
