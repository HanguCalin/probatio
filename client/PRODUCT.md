# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: the demo audience.** Hackathon judges and attendees scan a QR code, run the live tests on their own phones (some on laptops), and watch the results on a projector. They meet Probatio cold, standing in a hall, with one hand on a phone and about a minute of attention.
- **Presenters (the team).** Drive the stage view and the bank scene live during the pitch; need it to be readable from the back of a room and recoverable when something fails.
- **Story user (pitch only):** a bank customer whose AI agent tries a payment outside its limits. Appears in the bank scene, not as a separate audience for this build.

## Product Purpose

Probatio is a general "are you human?" engine. Short, server-randomised live tests and silent background signals produce one explainable humanness score (a percentage plus a radar chart) instead of a pass/fail CAPTCHA. In the demo it is raced live against our own AI bots.

Success for this build: a judge completes the check on their phone, understands why they scored what they scored, and watches bots fail (and partly win) on the projector.

Thesis: in 2080 you can't prove you're human. You can only make faking it expensive and make someone accountable.

## Positioning

- Checks several channels against each other (face size vs motion sensor, screen colour vs skin reflection, pursuit vs a stimulus only the server knows) instead of one signal.
- Graded, explainable score per evidence family, not a pass/fail gate.
- Shows its own attacks honestly: an attack matrix of which bot beats which layer.
- Never hard-blocks: pass, step up, or escalate to a passkey fallback.

## Operating Context

- Three surfaces: `/play` (phone or laptop, entered from a QR), `/stage` (projector: radars side by side, leaderboard, attack matrix, human false positives), `/bank` (laptop plus phone: agent request → phone push → step-up → passkey).
- Live tests: Motion-Noise Pursuit (~10 s), Light & Move (~12 s, phone), Hand Over Face (~6 s, laptop first), Mirror Hand (~20 s, laptop).
- Camera and motion sensors need HTTPS and a permission prompt; on iPhone the motion permission must be requested directly inside a tap.
- Noisy, brightly or dimly lit hall; shared hotspot; projector at a distance.
- Bots drive the same UI through fixed `data-testid`s (`contracts/README.md` §4); these must not change.

## Capabilities and Constraints

- Stack: Next.js (App Router) + Tailwind in `client/`; FastAPI server; contracts in `contracts/` are frozen.
- The server randomises every stimulus; the client never receives the answer.
- Video, audio and face data never leave the device; only computed features are sent.
- **Agent traps:** hidden, ordinary-looking UI copy (very low-contrast pixels and visually hidden DOM) that only AI agents read. They are deliberately low-contrast or hidden, must never mention AI, bots, agents or tests, and must be excluded from contrast and accessibility fixes. "X-ray mode" reveals them on stage.
- 24-hour build: checkpoints at H6 (permissions on iPhone and Android) and H12 (one test end to end); feature freeze at H20.

## Brand Commitments

- Name: **Probatio** (Latin, "the proof"). Tagline: ***errare humanum est*** (to err is human).
- Voice: plain and friendly. Clear, helpful copy with no persona or jargon ("One more test to go."). Never mock the user for a low score.
- The bank in `/bank` is a **fictional bank**: no real bank's name, logo or colours, including the sponsor's.

## Evidence on Hand

- No real user data, scores or testimonials yet. Leaderboard, attack-matrix and false-positive figures come only from real sessions during the event; never fabricate them.
- Cited research facts live in `docs/DECISIONS.md` §2 (some marked "verify before citing").

## Product Principles

1. Look for human imperfection: lag, overshoot and uneven error are the evidence, not mistakes.
2. Explain every score: each result shows which signals moved it and why.
3. Never a dead end: a declined or failed test routes to a step-up or fallback, never a silent block.
4. Honest about limits: show what our own bots can beat.
5. Works in the hall: one-handed on a phone, readable on a projector, survives a flaky network.

## Accessibility & Inclusion

- Every test is skippable; skipping routes to the fallback floor, not a penalty screen.
- Reduced-motion mode; at most 3 colour changes per second; no strobing; no saturated red flashes; a photosensitivity warning before Light & Move.
- Head-only alternatives for Hand Over Face; low-contrast, slower variant of Pursuit.
- Code-level traps carry `aria-hidden`; tripping a trap only flags, never blocks.
