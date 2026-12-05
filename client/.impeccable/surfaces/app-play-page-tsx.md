---
version: 1
slug: "app-play-page-tsx"
primary_target: "app/play/page.tsx"
related_targets: []
---

# Surface: /play

Mode: Operate. Phone first (390 px), laptop second (1440 px). Entered from a QR code in a noisy, mixed-light hall.

Audience and job: a judge or attendee completes Probatio's check in about a minute: grant camera and motion, run 2–3 short tests (phone: 2, laptop: 3), see an explainable score, optionally put a nickname on the board. The contract only takes `nickname` on `POST /sessions`, so a nickname input must come before the session is created (or needs a contract change).

Constraints: `data-testid`s from contracts (start-btn, test-next-btn, result-card…) are frozen; every test skippable; a denied permission routes to the fallback, never a dead end; reduced motion honoured; iOS motion permission requested synchronously inside the tap.

## Direction contract

THESIS: Proving you're human should feel like walking through a well-signed border crossing: you always know which gate you're at and which comes next. Refuses the KYC stepper with illustrations and a blue Continue button.

OWN-WORLD: European airport wayfinding. Flat signal-yellow sign fields (#FFCC00) owning whole bands, graphite (#2A2D31) sign panels and text, terminal-floor grey ground (#E6E6E1), white for information panels, lane-light green only for cleared states and a lane red only for blocked ones. Atkinson Hyperlegible Next as the only face, heavy weights for signs. Authored single-stroke pictograms in graphite tiles. Number tiles for gates. No gradients, glass, glow or cards.

STORY: The visitor understands it's a few short tests and that video stays on the phone, taps once to start, grants access, and sees each gate clear one by one toward a result.

FIRST VIEWPORT: Top head rule: "Probatio" left, "Gate 1 of 3 · next: Follow the shape" right. Full-width yellow sign band: graphite pictogram tile, number tile 1, "Camera & motion" at ~34 px heavy, arrow. Below: one-line intro, the gate list (number tile + name + duration, current gate yellow), privacy panel with full border and lock pictogram. Primary action "Start the check" (graphite, 64 px tall, full width) pinned at thumb height.

FORM: Gate Signage, the assigned direction (position 6 on the ordered list), raised by Zoo Guide Map (region-scale colour), High-Density Mosaic (stage density), Character Roster (fixed leaderboard furniture), Lexicon (head rule names span and next stop). seed:a7e9428933c224bb. Signature move: the sign band advances gate to gate; a cleared gate's number tile turns to a green lane light with a check.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
