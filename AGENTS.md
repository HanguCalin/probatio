# AGENTS.md

Rules for AI coding agents working in this repo. Short on purpose: details live in the linked docs.

## 1. What this is

Probatio is a hackathon entry (Deutsche Bank, "ESTI UMAN? CAPTCHA is dead"): a general "are you human?" engine. Short, server-randomised live tests and silent background signals produce one explainable humanness score, raced live against AI bots. Team: Calin, Matei, Tudor. 24 hours.

- Decisions and open items: [docs/DECISIONS.md](docs/DECISIONS.md)
- Scope, architecture, test specs, scoring, timeline: [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)
- Who does what: [docs/TASKS.md](docs/TASKS.md)
- Data shapes everyone builds against: [contracts/README.md](contracts/README.md)

## 2. Session routine

1. **Start:** read `docs/DECISIONS.md` and your user's personal handoff `handoffs/<name>.md` (git-ignored; create it from `docs/HANDOFF_TEMPLATE.md` if missing). Ask your user who they are if you don't know.
2. **End:** rewrite `handoffs/<name>.md` from the template: done, current state, next steps, blockers, contract changes to propose.
3. Never edit another person's handoff. Edit `docs/DECISIONS.md` only when your user says the team decided something.

## 3. Ownership

Edit only the folders owned by the person you work for.

| Folder | Owner |
| --- | --- |
| `client/` | Calin |
| `client/lib/features/` | Tudor |
| `server/` | Matei (frame streamer in `server/challenges.py`: Calin) |
| `attacks/`, `analysis/` | Tudor |
| `contracts/` | Shared: frozen (see §4) |
| `docs/` | Shared: edit only when asked |

## 4. Contracts are frozen

Never change anything in `contracts/` (endpoints, field names, feature keys, `data-testid`s, trap format) unless your user explicitly says the team agreed. Write proposed changes in the handoff instead. This rule is what lets three people work in parallel.

## 5. Commands

Owners fill these in when their folder is set up.

| Folder | Install | Run | Test |
| --- | --- | --- | --- |
| `client/` | `npm install` | `npm run dev` | TBD |
| `client/lib/features/` | `npm install` | n/a | `npx vitest` |
| `server/` | `pip install -r requirements.txt` | `uvicorn main:app --reload` | `pytest` |
| `attacks/` | TBD | TBD | n/a |

## 6. Conventions

- **Commits:** Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`…). **No AI attribution:** no `Co-Authored-By: Claude …` or other AI trailer, no "Generated with …" line, in commits or PR descriptions.
- **Branches:** `<name>/<topic>` (e.g. `matei/scoring`). Merge to `main` through a PR; never push to `main` directly.
- **Code:** TypeScript strict; typed Python (type hints, Pydantic models). Feature modules in `client/lib/features/` are pure functions: no DOM, no network.
- **Tests pass before every PR.**

## 7. Hard rules: privacy and security

- Never commit `.env`, API keys or connection strings. Add new variable names to `.env.example` only.
- Video, audio, images and face data never leave the device. Only computed features (timings, scores) reach the server.
- No raw recordings or raw traces in the repo (`analysis/data/` and `recordings/` are git-ignored).

## 8. Design rules (from our decisions)

- The server randomises every stimulus (paths, colours, commands, angles, traps); the client never receives the answer.
- Scoring: `max` within a family, clip to [−2, +2], cap the client total at +3. Never sum correlated signals.
- A missing or declined test routes to the fallback floor (passkey + lower limit), never to an easy pass.
- Never hard-block a user: pass, step up, or escalate.
- Agent-trap text looks like normal UI copy and never mentions AI, bots, agents or tests. Canary tokens are unique per session.
- Accessibility: every test skippable, a reduced-motion mode, at most 3 colour changes per second, no strobing, `aria-hidden` on code-level traps.

## 9. Scope guard

Don't add tests, signals, endpoints or features that aren't in `docs/PROJECT_PLAN.md`. Suggest them in the handoff instead. Three agents adding "small extras" at once is how a 24-hour project fails.

## 10. Hackathon mode

Respect the checkpoints: phone permissions working at hour 6, one test end to end at hour 12, feature freeze at hour 20. A test that misses its checkpoint is cut, not stretched. A simple version that works beats a clever one that doesn't.
