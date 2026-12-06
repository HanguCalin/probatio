"""Probatio API (contracts/README.md §1). Run: uvicorn main:app --reload   ·   Try it: http://localhost:8000/docs"""

import logging
import random
import secrets
import uuid
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Any

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import TypeAdapter

import attestation
import challenges
import passkeys
from config import Settings, get_settings
from models import (
    CreateSessionRequest, CreateSessionResponse, FinishRequest, FinishResponse, Health,
    LeaderboardEntry, OkResponse, PlanStep, ResultsRequest, SessionStatus, SignalsRequest, StageResponse,
    TrapConfig, VerifyTokenRequest, VerifyTokenResponse,
)
from plans import DEVICE_TESTS, make_plan, new_pursuit_seed
from scoring import score, score_input
from sessions import find_session, get_cfg, get_store, is_expired, load_session
from store import MemoryStore, SessionRecord, Store, good_history, utcnow
from traps import draw_traps

log = logging.getLogger("probatio")
_PLAN = TypeAdapter(list[PlanStep])


def public_plan(stored: list[dict[str, Any]]) -> list[Any]:
    """The stored plan as the client may see it. The param models declare only public fields, so the
    pursuit seed (and any future server-only param) is dropped here (DECISIONS #19)."""
    return _PLAN.validate_python(stored)


def make_store(cfg: Settings) -> Store:
    if cfg.has_database:
        from pg_store import PgStore
        return PgStore(cfg.database_url)
    log.warning("DATABASE_URL not set: using the in-memory store (data is lost on restart)")
    return MemoryStore()


def ping_database(store: Store) -> None:
    try:
        store.ping()
    except Exception as exc:  # never raise from a background task; don't log the message here (it can name the host)
        log.warning("database ping failed: %s", type(exc).__name__)


def create_app(cfg: Settings | None = None, store: Store | None = None) -> FastAPI:
    cfg = cfg or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings = cfg
        app.state.store = store or make_store(cfg)
        app.state.signing_key = attestation.signing_key(cfg.probatio_signing_secret)
        app.state.used_tokens = attestation.UsedTokens()
        yield
        close = getattr(app.state.store, "close", None)
        if close and store is None:  # only close stores this app created
            close()

    app = FastAPI(title="Probatio API", version="0.1.0", lifespan=lifespan,
                  description="Errare humanum est. Server-random tests in, one explainable humanness score out.")
    app.add_middleware(CORSMiddleware, allow_origins=cfg.cors_origin_list, allow_credentials=True,
                       allow_methods=["*"], allow_headers=["*"])
    app.include_router(passkeys.router)
    app.include_router(challenges.router)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Don't echo the submitted input back: it may hold NaN (not JSON-encodable) or an agent's payload.
        detail = [{"type": e["type"], "loc": list(e["loc"]), "msg": e["msg"]} for e in exc.errors()]
        return JSONResponse({"detail": detail}, status_code=422)

    @app.get("/health", response_model=Health, tags=["meta"])
    def health(background: BackgroundTasks, store: Store = Depends(get_store)) -> Health:
        # Also the warm-up call (Render's free plan sleeps, Neon suspends): the database ping runs after the
        # response is sent, so a slow or unreachable database never fails Render's health check.
        background.add_task(ping_database, store)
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

    @app.get("/sessions/{session_id}", response_model=SessionStatus, response_model_exclude_none=True,
             tags=["sessions"])
    def session_status(session_id: str, nonce: str = Query(...), store: Store = Depends(get_store),
                       cfg: Settings = Depends(get_cfg)) -> SessionStatus:
        # The bank laptop polls the customer's outcome. Never 410: expiry is reported in `status`.
        rec = find_session(store, session_id, nonce)
        if rec.finished_at is not None and rec.decision:
            return SessionStatus(status="finished", humanness=rec.decision["humanness"],
                                 decision=rec.decision["decision"])
        if is_expired(rec, cfg):
            return SessionStatus(status="expired")
        # Open: the same plan and traps as the POST /sessions response, so a phone can join this session
        # (contracts §6). The pursuit seed stays on the server (#19); traps carry no separate canary field.
        return SessionStatus(status="open", plan=public_plan(rec.plan),
                             traps=[TrapConfig.model_validate(t).public() for t in rec.traps])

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
    def finish(session_id: str, body: FinishRequest, request: Request, store: Store = Depends(get_store),
               cfg: Settings = Depends(get_cfg)) -> FinishResponse:
        rec = load_session(store, cfg, session_id, body.nonce, open_only=False)
        # Re-scored on every call: results and signals are closed after the first finish, so only a
        # later passkey step-up can change the outcome. Same inputs give the same answer (idempotent).
        out = score(score_input(rec))
        store.finish(rec.id, out.stored())
        # Signed from the first finish time: repeating /finish gives the same token, never a fresher one.
        finished_at = (store.get_session(rec.id) or rec).finished_at or utcnow()
        token = attestation.mint(
            request.app.state.signing_key, session_id=rec.id, decision=out.decision, humanness=out.humanness,
            families=out.families, trigger=rec.trigger, risk=rec.risk, issued_at=finished_at.timestamp(),
            session_expires_at=(rec.created_at + timedelta(seconds=cfg.session_ttl_s)).timestamp())
        return FinishResponse(humanness=out.humanness, decision=out.decision, families=out.families,
                              reasons=out.reasons, attestation_token=token)

    @app.post("/verify-token", response_model=VerifyTokenResponse, response_model_exclude_none=True,
              tags=["sessions"])
    def verify_token(body: VerifyTokenRequest, request: Request) -> VerifyTokenResponse:
        # For the relying party's backend (server to server): signature, issuer and expiry; optionally single use.
        # The relying party must still check the claims against its own action: sub is the session it started,
        # decision == "pass", and action.risk matches (a low-risk pass is not a pass for a payment).
        try:
            claims = attestation.verify(request.app.state.signing_key, body.token)
        except attestation.TokenError as e:
            return VerifyTokenResponse(valid=False, reason=str(e))
        if body.consume and not request.app.state.used_tokens.consume(str(claims.get("jti")), claims["exp"]):
            return VerifyTokenResponse(valid=False, reason="already used")
        return VerifyTokenResponse(valid=True, claims=claims)

    @app.get("/leaderboard", response_model=list[LeaderboardEntry], tags=["stage"])
    def leaderboard(limit: int = Query(20, ge=1, le=100), store: Store = Depends(get_store)) -> list[dict[str, Any]]:
        return store.leaderboard(limit)

    @app.get("/stage", response_model=StageResponse, tags=["stage"])
    def stage(limit: int = Query(200, ge=1, le=1000), store: Store = Depends(get_store)) -> dict[str, Any]:
        # Finished sessions with an actor (only stored in calibration mode), newest first.
        return {"sessions": store.stage(limit)}

    return app


app = create_app()
