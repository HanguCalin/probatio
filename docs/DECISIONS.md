# Probatio: decisions

Everything decided so far, why, and what is still open. This file changes only when the team makes a decision. Read it first; the full plan is in [PROJECT_PLAN.md](PROJECT_PLAN.md) and the per-person checklists in [TASKS.md](TASKS.md).

*As of 2026-12-05.*

## 1. The challenge

- **Sponsor:** Deutsche Bank. **Title:** "ESTI UMAN? CAPTCHA is dead, prove it another way." Likely run from DB's Bucharest tech centre (unconfirmed; no public event page was found).
- **Brief:** set in 2080. AI can think, create, communicate and imitate human behaviour; CAPTCHAs and "I'm not a robot" checkboxes no longer separate humans from AI. Build an app that explores and tests the boundary between human and artificial intelligence.
- **Flyer hints:** "iris analysis", "empathetic response?".
- **Judging (1–5 each):** prototype quality · theme relevance & UX · originality · impact · final presentation.
- **Constraints:** 24 hours, team of 3 (Calin, Matei, Tudor), web/mobile, Python/JS.

## 2. What the research found (short)

Full material in `docs/research/`: the ranked shortlist report, the prior-art catalog (~500 entries) and five research notes.

- **Broken:** image CAPTCHAs (a YOLO model solves 100% of reCAPTCHAv2), chat Turing tests (GPT-4.5 with a persona judged human 73% of the time), written empathy (AI rated more compassionate than crisis responders), keystroke timing (forged at ≥ 99.8% evasion), webcam heartbeat, voiceprints.
- **Still holding (dated snapshots):** interactive, closed-loop tasks (humans 93% vs best agent 40% on Open CaptchaWorld), low-level browser behaviour against naive agents (two features catch 100% of agents), active liveness gestures against face swaps (AUC 0.988, small study), multi-sensor physical consistency (no published attack fakes all channels together; absence of evidence).
- **Overdone at hackathons:** deepfake/AI-content detectors, World ID gates, chat "human or bot" games, "real or AI" image quizzes, mouse/keystroke CAPTCHAs, mini-game CAPTCHAs. 13 "reinvented CAPTCHA" projects already exist (e.g. Yuno, Latcha, moCaptcha, freak-cha).
- **Thin (gap):** verifying the human behind an AI agent; accessible verification; explainable graded scores.
- **Banking facts:** EEA payment fraud €4.2bn in 2024, customers bore ~85% of credit-transfer fraud losses (EBA/ECB); DB warned about fake staff calls asking customers to approve photoTAN/BestSign (2025) and AI-generated voices (2026); DB was in the Mastercard Agent Pay pilot where the human approves with a passkey; DB + Ant Digital white paper on "bounded agentic execution" (Nov 2026); PSR makes banks refund bank-impersonation fraud; banks must accept the EU digital ID wallet from end of 2027; AI Act Art. 50 applies from Aug 2026.

## 3. Decision log

| # | Decision | Why |
| --- | --- | --- |
| 1 | Build a **gauntlet of short live tests + silent background signals** with a **graded, explainable score** (radar), not pass/fail | No single signal survives a determined attacker; many cheap-to-check, expensive-to-fake signals together raise the cost of faking |
| 2 | **Strength = what an attacker must fake at once**: a server-random stimulus, an involuntary or closed-loop response, several channels that must agree physically, tight timing | Single-channel checks (camera alone, typing alone) are already broken |
| 3 | **Motion-in-noise test kept, but scored on pursuit**, not recognition | Frame differencing finds the shape in milliseconds; following it with human lag, overshoot and corrections is the hard part |
| 4 | Flash & Tap → **Light & Move** | Camera alone falls to virtual-camera injection; face size + reflection + motion sensor must agree |
| 5 | **Illusion test dropped** | Latcha (HackEurope 2026) already built it; bots can learn the "human answer" |
| 6 | **Mouse/keyboard force not possible** | Standard hardware reports only on/off; browsers give no force data. Click Echo (mic) was proposed instead, then cut |
| 7 | **Trust factor kept only as "trust decides how many tests"**; recommendation graph cut | A trusted device can still be driven by an agent or malware; recommender penalties invite griefing and already exist (Kleros) |
| 8 | **Hidden backspace test replaced** | Hidden checks are found once the app is public; fake typos are trivial; it penalises fast typists and assistive tools |
| 9 | **General engine, banking as the closing example** | The brief is general; theme relevance is scored on testing the human/AI boundary; banking gives impact and suits the sponsor |
| 10 | **Independent review → scope cut** to the core (~43 h) | The full concept needed 60–85 h vs ~40–45 h available |
| 11 | **Capped scoring + fallback floor** | Signals are correlated (one custom client fakes most); "missing = zero" allowed a downgrade attack |
| 12 | **Agent traps** added, disguised as normal UI copy with session-unique canaries | Exploits AI's tendency to follow page instructions; an obvious "if you are an AI…" line would be filtered |
| 13 | **Neon** instead of SQLite | Shared across the team and the deployed server, survives redeploys, per-person branches |
| 14 | **4th live test: Hand Over Face** + 2 signals (input-type mismatch, WebGL renderer) | Strongest evidence against live face swaps; only laptop camera test; signals cheap and cover emulators and VMs |
| 15 | Name **Probatio** (Latin: "the proof", "the test"); tagline *errare humanum est* | Latin name requested; tagline matches "we look for human imperfection" |
| 16 | **Work split: Calin ~50%**, Matei and Tudor ~25% each, fully parallel via contracts | Calin has the strongest Claude setup; teammates have little account/infra experience |
| 17 | **Family score = strongest positive + strongest negative** (clipped ±2), not plain `max` | With `max`, a good signal hides bot evidence, and negative-only families (env, trap) keep the mildest penalty |
| 18 | **Optional `device: phone \| laptop`** on `POST /sessions`; the plan holds only tests that device can run | A skipped test routes to the fallback floor, so without it nobody could pass without a step-up |
| 19 | **Pursuit seed and canaries stay on the server**: no `seed` in plan params, no separate `canary` field on traps | A public repo lets a bot rebuild the path from the seed; a separate canary field tells a bot which token to avoid. X-ray mode gets canaries from a stage endpoint if needed |
| 20 | Passkey calls bound to the session (`session_id` + `nonce`); `trap_fields` meaning fixed; optional `nickname`; `landmark_glitch: true` = bad; touch devices send mouse features as `null` | Clarifications from PR #4 |
| 21 | **Canary → human step-up**, not escalation | A human using an AI assistant trips the canary too |
| 22 | "Fewer tests for low-risk sessions": later, after H12 | Scope |
| 23 | **Work split update:** the pursuit frame streamer (`server/challenges.py`) and the Render server deploy move from Calin to Matei. Calin keeps the pursuit client UI, the Vercel client deploy and the production secrets | Matei's backend checklist was done and CI green; Calin carried ~50% |
| 24 | **The pursuit path reaches the client only after the last frame** (JSON end message, one stream per session); during the test the client gets only noise frames | `pursuit.js` computes the features on the client and needs the path. Trade-offs: a dropped stream is not retried (Wi-Fi drop → fallback floor, never a block); client features can be faked, so they stay capped |
| 25 | **Bank scene: the phone joins by QR scan**, not a push notification; two sessions (agent on the laptop, customer on the phone) | No push service needed; an agent caught in its own session can never reach `pass` (contracts §6) |
| 26 | **Pursuit scoring rules (Tudor's proposal, PR #12):** `lag_ms` 100–500 ms (+0.6 / −1.0), `overshoot` ≥ 0.05 (+0.4 / −0.6), `err_var` ≥ 0.15 (+0.6 / −1.2), and **`corrections` no longer scores**: it keeps its entry with weight 0 (`good: 0, bad: 0`), because the weights file must list every contract feature and the feature is still sent. Matei applies them in `server/scoring_weights.json`; recalibrate at H16 with real plays | With the current rules, bots that add human-like delay and noise score +0.4 on pursuit (look human); these turn them to −1.2 while the synthetic human stays at +1.6. `corrections ≥ 3` separates nobody: people and noisy bots both make ~70 in 10 s. Synthetic data only, so check smooth real trackers first at H16 |
| 27 | **Raw input formats for the feature modules:** passive gets `inputs` (`InputEvent`s per field) and `env.mobile`, `env.webdriver`, `env.botd`; Mirror Hand gets `path`, `cursor`, `phases`. `jitter_rho` stays a diagnostic, not a contract feature | Without `inputs`, `text_without_keys` is always `null`. These formats never leave the browser (collectors → modules). Adding `jitter_rho` would need a new scoring rule and server check: only if calibration shows it separates |
| 28 | **Feature modules stay plain JavaScript**, not TypeScript; input and output shapes are documented in each module's header comment | Pure maths with 38 passing tests; converting costs time and adds nothing. The Next.js app imports JS directly |
| 29 | **Join gap: `GET /sessions/{id}?nonce=` also returns `plan` and `traps` while `status` is `open`** (same values and shapes as `POST /sessions`: no pursuit seed, no separate canary field; omitted when finished or expired) | The bank scene's phone joins session B from the QR code (§6) and had no route to get its plan and traps. Found by Calin, agreed by all three. Anyone holding B's nonce could already post to B (§6 known limit), so this exposes nothing new |

## 4. Ideas considered and parked

- **AgentLeash** (passkey-signed spending limits for AI agents): the top idea of the shortlist; survives as the bank closing scene.
- **Really-DB?** (verified-caller badge against fake bank-staff calls), **Voight-Kampff 2080** (involuntary empathy reaction), **Vouch Ring**, **ProofCam** (C2PA capture), **Launder Lab**, **EUDI Human Pass**: see the shortlist report.
- **Saccade Jump** (eye direction only), **Moving Target Typing**: stretch/bench.
- **Empathy-paradox moment** (audience picks the "more human" consoling message, and it was the AI): 10 s, not scored, addresses the flyer hint.

## 5. Open items

- [ ] **UI style:** Calin is choosing it. Direction discussed: 2080 "border control" booth (dark, one neon accent, monospace HUD, result as a passport stamp, glitch on "SYNTHETIC DETECTED", reduced-motion mode, no strobing)
- [ ] **Demo script:** deferred; draft exists in chat history (judge plays → bots fail → smart bot partly wins → leaderboard + false positives → bank finale)
- [x] **Contracts:** v2 agreed and merged (PRs #9, #10)
- [ ] **Verify before citing:** MVCAP (arXiv 2609.27461), the EBA quote on SCA and authorised fraud, World/BayLDA case status, Neon free-tier limits
- [ ] Search Devpost and the web for the name and the idea before committing
- [ ] Check hackathon rules on pre-written code
- [ ] "Jev" (analysis tool): couldn't be identified; not needed (pandas or SQL on Neon is enough)
- [ ] The Claude doc version of the plan (private until shared): https://claude.ai/artifact/AUJp5cSdGF7LKQprhBUXfv. Its page title still shows an old name; rename it on claude.ai

## 6. Where things are

| What | Where |
| --- | --- |
| Full plan | `docs/PROJECT_PLAN.md` |
| Per-person checklists | `docs/TASKS.md` |
| Contracts (draft) | `contracts/README.md` |
| Shortlist report (11 ranked concepts) | `docs/research/shortlist-report.md` |
| Prior-art catalog | `docs/research/prior-art-catalog.md` |
| Research notes (CAPTCHA attacks, human signals, banking, prior ideas, provenance) | `docs/research/notes/` |
| Environment variables | `.env.example` |
