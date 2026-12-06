# Probatio: tasks per person

Everyone works in parallel. The only shared dependency is `contracts/`, drafted by Calin in the first hour and agreed by all three. After that, nobody waits for anybody.

**Folder ownership:** `client/` = Calin · `client/lib/features/` = Tudor · `server/` = Matei (incl. the pursuit frame streamer) · `attacks/`, `analysis/` = Tudor · `contracts/` = shared, changed only when all three agree.

**Secrets:** real keys and connection strings live only in your local `.env` (never committed). Variable names are in `.env.example`.

---

## Step 0: together, ~1 hour

- [x] **Calin:** repo access for Matei and Tudor (`main` can't be protected: team rule, see GitHub below)
- [ ] **Calin:** first draft of `contracts/README.md` (API, feature, bot contracts) with Claude, shared within 20–30 min
- [ ] **Matei:** review the API contract; turn it into Pydantic models
- [ ] **Tudor:** review the feature contract; add example JSON files
- [ ] **Calin + Tudor:** agree the `data-testid` list the bots will use
- [ ] **All:** agree on the contracts, merge, then split up

---

## Calin: accounts, infra, frontend, camera tests, integration (~50%)

### Accounts and infrastructure (do first, hand out access)

- [x] **Neon:** create project `probatio`, region EU (Frankfurt). Create branches `main` (demo), `matei-dev`, `tudor-dev`. Copy each branch's **pooled** connection string (host contains `-pooler`) and send it privately to its owner
- [x] **GitHub:** invite Matei and Tudor. Protecting `main` is not possible on a free private repo, so "PRs only, never push to `main`" is a team rule (AGENTS.md §6)
- [ ] **HTTPS:** Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:3000`) for quick HTTPS to a laptop; the deployed client goes on Vercel (the server's Render deploy is Matei's)
- [ ] **LLM API key** (Anthropic, `LLM_API_KEY`): **Calin's job.** Calin creates and owns the key; the browser-use bot uses it. **Budget: about $7 prepaid in total, no top-ups**, so keep bot runs few and short
- [ ] Keep `.env.example` up to date when you add a variable

### Frontend

- [ ] Next.js app shell (PWA), routes `play`, `stage`, `bank`
- [ ] Mock API (MSW or static JSON from `contracts/`) until Matei's server is connected
- [ ] Camera + motion permission flow, tested on iPhone and Android by H6 (`DeviceMotionEvent.requestPermission()` inside a tap handler)
- [ ] Raw collectors for the passive layer (pointer, touch, key, paste, focus events, WebGL renderer string, camera labels) feeding Tudor's `passive.js`
- [ ] Radar chart + result card
- [ ] Stage view: radars side by side, QR leaderboard, attack matrix, "human false positives" view
- [ ] Trap rendering from the server's trap config + X-ray mode
- [ ] Bank scene: agent request → QR scan on the phone → step-up → passkey (contracts §6)
- [ ] UI style (Calin is choosing it); reduced-motion mode, no strobing

### Tests (end to end)

- [ ] **Motion-Noise Pursuit:** client UI with per-frame timestamps, on Matei's frame streamer (`contracts/` §3); features via Tudor's `pursuit.js`
- [ ] **Light & Move:** MediaPipe face, colour schedule rendering, skin-colour sampling, motion samples, sync features
- [ ] **Hand Over Face:** MediaPipe Hand + Face Landmarker, command prompts from the server, onset delay, gesture check, landmark-glitch check (laptop first)
- [ ] **Mirror Hand:** UI only; features via Tudor's `mirrorHand.js`

### Integration and demo

- [ ] Swap mocks for the real API
- [ ] Import Tudor's feature modules
- [ ] Deploy the client on Vercel; send Matei the URL (CORS, passkeys) and paste the Neon `main` string into Render; HTTPS on all phones
- [ ] Backup video of every demo segment

---

## Matei: backend core, scoring, database (~25%)

**How you work without a frontend:** FastAPI's `/docs` page lets you call every endpoint in the browser. Automated tests with pytest + httpx. Your own Neon branch (`matei-dev`) to break freely.

- [ ] FastAPI skeleton in `server/`, CORS from `.env`, `/health`
- [ ] Pydantic models from `contracts/`
- [ ] **Sessions:** create session, nonce, random test plan (which tests, in which order, with parameters)
- [ ] **Random parameters:** pursuit path seed, colour schedule (slow hue shifts, ≤ 3 changes/s, no saturated red), Hand Over Face commands (2 from the pool), Mirror Hand rotation angle (30–60°), trap config (2–3 traps from Tudor's pool, session-unique canary token)
- [ ] **Results endpoint:** accepts feature JSON per test, checks the nonce, stores in `results`
- [ ] **Scoring engine** (`scoring.py`): families, strongest positive + strongest negative within a family (DECISIONS #17), clip to [−2, +2], cap client total at +3, prior +1 for returning passkey device, sigmoid → humanness %; decision tiers by action risk; fallback floor. Unit tests: "bot-like features must score under 60%", "human-like over 90%"
- [ ] **Canary check:** did any submitted field contain this session's canary? → trap family −2
- [ ] **Database:** tables `devices`, `sessions`, `results`, `decisions`, `leaderboard` (view), migration SQL, seed script with fake sessions
- [ ] **Calibration mode:** when `CALIBRATION_MODE=true`, sessions can be labelled with an `actor` (`human`, `browser_use`, `smart_bot`, `replay`)
- [ ] **Passkeys** (py_webauthn): register/auth options + verify; unit tests now, real test later with Chrome's virtual authenticator
- [ ] Returning-device rule: known passkey device with good history → fewer tests in the plan
- [ ] After H16: apply calibrated weights from Tudor
- [x] **Pursuit frame streamer** (`server/challenges.py`, moved from Calin, DECISIONS #23): `WS /sessions/{id}/pursuit`, 1-bit 256×256, ~30 fps, path from the session's random seed; spec in `contracts/` §3 (DECISIONS #24)
- [x] **Deploy** on Render (`render.yaml`): migrations in the build, `/health` also wakes the server and Neon; values set in the Render dashboard

**Done when:** every endpoint in `contracts/` works in `/docs`, tests pass, and the scoring tests pass with Tudor's example JSON.

---

## Tudor: feature modules, attacks, calibration (~25%)

**How you work without a frontend:** feature modules are pure functions (data in, features out), tested with Vitest on generated data. A ~50-line plain HTML capture page records real mouse/touch/motion events and downloads them as JSON (your own tool, not the app). Bots first target the capture page or a dummy form; the `data-testid` contract makes them work on the real app later.

### Feature modules (`client/lib/features/`, pure JS, no UI)

- [ ] `pursuit.js`: shape path + pointer path → lag (cross-correlation), overshoot, corrections, error variability
- [ ] `mirrorHand.js`: traces per phase → learning curve, aftereffect
- [ ] `passive.js`: event log → mouse event rate, teleport-click ratio, text without key events, input-type mismatch, WebGL renderer verdict
- [ ] Synthetic data generators: human-like (jitter, lag, corrections) vs bot-like (straight lines, zero lag, teleports)
- [ ] Vitest tests for every module; outputs match the feature contract
- [ ] Capture page (`analysis/capture.html`) to record real traces

### Attacks (`attacks/`)

- [ ] `browser_use_agent.py`: browser-use + LLM key (from Calin; **about $7 in total for the whole hackathon**: few, short runs, cheap model while testing), completes the flow by `data-testid`
- [ ] `smart_bot.py`: Playwright with human-like curved mouse paths and jitter
- [ ] `frame_diff.py`: frame-differencing solver; first on your own generated noise frames, then Matei's/Calin's stream
- [ ] `obs_replay.md`: OBS virtual-camera replay setup with a recorded video

### Content and analysis

- [ ] Agent-trap wording pool: 8–10 variants across the 4 trap types, as JSON (`contracts/traps.json`). Rules: looks like normal UI copy, never mentions AI/bot/agent/test, contains `{canary}` where relevant
- [ ] Calibration notebook (`analysis/calibration.ipynb`): pandas from Neon, compare human vs bot per feature, propose weights
- [ ] Attack matrix: which attack beats which layer (fill during calibration)

**Done when:** modules pass tests on synthetic and captured data, all four attacks run against the dummy page, and the trap pool is merged.

---

## UI polish (from Tudor's design review, 2026-12-06)

Tudor's blind review of a production build scored the client 5.3/10. These are the fixes that a judge will actually see. Skipped for now: SEO and meta tags, robots/sitemap, page transitions, button hover, `/stage` on phones, the dashes in empty `/stage` cells, the skip link.

**Hand-off (AGENTS.md §3):** `client/` is Calin's; for these tasks only, Calin hands the files listed under each person to them. `calin/bank-join` is merged (#41), so `PlayFlow.tsx` is free. Matei and Calin have no file in common, so their tasks run in parallel and merge in any order. Every task: tests pass (`cd client && npm test && npx tsc --noEmit && npm run lint`), then the review loop (§11), then a PR.

### Matei (~45 min–1 h)

Files: `client/components/stage/StageView.tsx` (and its tests). Nothing else in `client/`.

- [ ] **`/stage` layout jump** (CLS 0.375 today): reserve a minimum height for the live panels (Latest runs, Attack matrix, Leaderboard, Human false positives) so nothing moves when the data arrives. It shows on the projector. Measure CLS before and after (Lighthouse or Chrome DevTools)
- [ ] **Way back to `/`** from `/stage`: the header logo links to `/` (a plain `next/link`, no new shared component)

### Tudor (~1 h)

Files: `client/components/traps/TrapLayer.tsx` (and its tests); the `<TrapLayer>` mount line in `PlayFlow.tsx` and `BankScene.tsx` (only after `calin/bank-join` is merged).

- [x] **Screen reader check:** your review found the 1×1 "Express confirmation" link read and reachable by a screen reader. On `main` (since PR #29) the link and its paragraph have `aria-hidden="true"` and `tabIndex={-1}`. Re-test on a current `main` build (VoiceOver or NVDA, plus Tab through the page). Still reachable → fix it first: AGENTS.md §8 requires it
- [x] **Faint traps look like grey smudges** (desktop y≈575, phone y≈1000–1120): move the `faint_pixels` copies to where fine print normally sits (the bottom of the page, aligned to the layout), so they read as page text rather than a stain. Keep them visible-but-faint: that is the screenshot channel, so don't hide them (`hidden_dom` already covers the code channel). X-ray mode must still show them
- [ ] **Re-run the blind review** once all UI polish PRs are merged, and post the new score

### Calin (~1–1.5 h)

Files: `client/components/play/PlayFlow.tsx`, `client/app/page.tsx`, `client/app/not-found.tsx` (new), the header of `client/components/bank/BankScene.tsx`. Tudor's `<TrapLayer>` mount line sits in `PlayFlow.tsx` and `BankScene.tsx`: leave that line alone so both PRs merge cleanly.

- [x] **Home page** (`app/page.tsx`, moved from Matei): today it is 4 plain links. Use the `/play` style (`client/DESIGN.md`): the yellow band with a large title, one sentence on what Probatio is (`client/PRODUCT.md`), and Play, Stage and Bank as large rows, at least 44 px tall
- [x] **404 page** (`app/not-found.tsx`, moved from Matei): same style, one line of copy, a link back to `/`
- [x] **Way back to `/`** from `/bank` (moved from Matei): the bank logo in the `BankScene.tsx` header links to `/`
- [x] **`/play` on phones:** the sticky action bar covers the permissions row. Add bottom padding equal to the bar's height (or scroll padding) so the last row clears it
- [x] **Way back to `/`** from `/play`: the "Probatio" logo links to `/` on the intro and result screens only; during a test it stays plain text, so a stray tap can't end someone's run

---

## Signed verdict for the bank (Tudor, 2026-12-06)

**Hand-off (AGENTS.md §3):** Matei hands Tudor `server/attestation.py` (new), `server/main.py`, `server/models.py`, `server/config.py`, `server/tests/test_attestation.py` (new) and `server/tests/test_calibration.py` (the finish-shape assertion only), plus the `PROBATIO_SIGNING_SECRET` name in `.env.example`, for this task only. Matei reviews the PR.

- [ ] `/finish` also returns `attestation_token` (optional, HMAC-SHA256 JWT: `sub`, `jti`, `iat`, `exp` = the session's end (so a passkey step-up later in the session still verifies), `decision`, `humanness`, `families`, `action`, `on_device_only`, `biometric_storage`); the same verdict always gives the same token
- [ ] `POST /verify-token` `{ token, consume? }` → `{ valid, reason?, claims? }` for the bank backend
- [ ] Contract text (`contracts/README.md` §1) once Calin agrees; the token preview in `/bank` is Calin's (not handed off)
- [ ] Matei sets `PROBATIO_SIGNING_SECRET` in the Render dashboard (and declares it `sync: false` in `render.yaml`); without it every restart makes a new key and older tokens stop verifying
- [ ] Scope: add one line to `docs/PROJECT_PLAN.md` (bank scene) once the team agrees; the bank backend must check `sub`, `decision == "pass"` and `action.risk` itself

## Integration (after the frontend is ready)

1. Calin swaps mocks for the real API (same contract).
2. Calin imports Tudor's modules into the test screens.
3. Tudor points the bots at the real app.
4. Calibration: everyone plays 5×, each bot runs 5×; Tudor proposes weights; Matei updates scoring.
