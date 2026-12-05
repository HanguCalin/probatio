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
2. **After each implemented task:** run the review loop (§11) before committing.
3. **End:** rewrite `handoffs/<name>.md` from the template: done, current state, next steps, blockers, contract changes to propose.
4. Never edit another person's handoff. Edit `docs/DECISIONS.md` only when your user says the team decided something.

## 3. Ownership

Edit only the folders owned by the person you work for.

| Folder | Owner |
| --- | --- |
| `client/` | Calin |
| `client/lib/features/` | Tudor |
| `server/` | Matei (incl. the pursuit frame streamer in `server/challenges.py`) |
| `render.yaml` (server deploy) | Matei |
| `attacks/`, `analysis/` | Tudor |
| `.github/` (CI workflows) | Calin |
| `contracts/` | Shared: frozen (see §4) |
| `docs/` | Shared: edit only when asked |

An owner can hand named files to someone else for one task. The hand-off is written in `docs/TASKS.md` (who, which files, which task); only those files, only for that task.

## 4. Contracts are frozen

Never change anything in `contracts/` (endpoints, field names, feature keys, `data-testid`s, trap format) unless your user explicitly says the team agreed. Write proposed changes in the handoff instead. This rule is what lets three people work in parallel.

## 5. Commands

Owners fill these in when their folder is set up.

| Folder | Install | Run | Test |
| --- | --- | --- | --- |
| `client/` | `npm ci` | `npm run dev` | `npm test` (Vitest; `npx tsc --noEmit`, `npm run lint`) |
| `client/lib/features/` | covered by `client/` | n/a | `npx vitest run lib/features` (from `client/`) |
| `server/` | `pip install -r requirements-dev.txt` (Python 3.12; deploy: `requirements.txt`) | `uvicorn main:app --reload` (no DB: `python devdb.py`) | `pytest` |
| `attacks/` | `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && .venv/bin/playwright install chromium` | `.venv/bin/python frame_diff.py --selftest` · `smart_bot.py` · `browser_use_agent.py` (LLM budget ~$7) | `.venv/bin/python test_frame_diff.py` |
| `analysis/` | `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt` | `python3 -m http.server 8080` (repo root) → `/analysis/capture.html` · `jupyter lab calibration.ipynb` | n/a |

## 6. Conventions

- **Commits:** Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`…). **No AI attribution:** no `Co-Authored-By: Claude …` or other AI trailer, no "Generated with …" line, in commits or PR descriptions.
- **Branches:** `<name>/<topic>` (e.g. `matei/scoring`). Merge to `main` through a PR; never push to `main` directly.
- **Code:** TypeScript strict; typed Python (type hints, Pydantic models). Feature modules in `client/lib/features/` are plain JavaScript (shapes documented in each module's header, DECISIONS #28) and pure functions: no DOM, no network.
- **Before every commit of implemented work:** tests pass **and** the review loop (§11) is done.

## 7. Hard rules: privacy and security

- Never commit `.env`, API keys or connection strings. Add new variable names to `.env.example` only.
- Video, audio, images and face data never leave the device. Only computed features (timings, scores) reach the server.
- No raw recordings or raw traces in the repo (`analysis/data/` and `recordings/` are git-ignored).

## 8. Design rules (from our decisions)

- The server randomises every stimulus (paths, colours, commands, angles, traps); the client never receives the answer during the test (the pursuit path arrives only after the last frame, DECISIONS #24).
- Scoring: within a family, strongest positive + strongest negative signal, clipped to [−2, +2]; cap the client total at +3. Never sum correlated signals, and never let a good signal hide bot evidence.
- A missing or declined test routes to the fallback floor (passkey + lower limit), never to an easy pass.
- Never hard-block a user: pass, step up, or escalate.
- Agent-trap text looks like normal UI copy and never mentions AI, bots, agents or tests. Canary tokens are unique per session.
- Accessibility: every test skippable, a reduced-motion mode, at most 3 colour changes per second, no strobing, `aria-hidden` on code-level traps.

## 9. Scope guard

Don't add tests, signals, endpoints or features that aren't in `docs/PROJECT_PLAN.md`. Suggest them in the handoff instead. Three agents adding "small extras" at once is how a 24-hour project fails.

## 10. Hackathon mode

Respect the checkpoints: phone permissions working at hour 6, one test end to end at hour 12, feature freeze at hour 20. A test that misses its checkpoint is cut, not stretched. A simple version that works beats a clever one that doesn't.

## 11. Review loop (after everything you implement)

Every piece of implemented work gets checked by an independent reviewer before it is committed. You are biased toward what you just wrote, so the reviewer must not see your reasoning.

1. **Finish the task** and run its tests.
2. **Spawn a fresh reviewer subagent** with the prompt below, filled in. Give it the task, the spec and the changed files, **not** your own explanation, conclusions or opinion of the code. No subagents in your tool? Open a fresh session and paste the same prompt.
3. **Fix every finding.** Verify each one, then repair it. The only exception is a finding that is demonstrably wrong (e.g. it contradicts `contracts/`): don't silently skip it; write why in the commit or PR description and in your handoff.
4. **Run the tests again.**
5. **Re-review once** if the fixes were substantial (new logic, more than a few lines). At most 2 review rounds per task; anything still open goes in the handoff.
6. Then commit.

### Reviewer prompt (always use exactly this, fill in the `{…}` parts)

```text
You are an independent code reviewer for the Probatio repo. You did not write this code
and you have no stake in it. Be skeptical: your job is to find what is wrong, not to approve.
Do not modify any files. Only read, run commands that do not change files, and report.

TASK THAT WAS IMPLEMENTED:
{one or two sentences: what the task was, copied from docs/TASKS.md or the user's request}

SPEC TO CHECK AGAINST:
- AGENTS.md (all rules, especially §3 ownership, §4 frozen contracts, §7 privacy, §8 design rules, §9 scope)
- contracts/README.md, sections: {which sections apply}
- docs/PROJECT_PLAN.md, sections: {which sections apply}

CHANGED FILES:
{list of files, or: run `git diff main...HEAD` / `git diff` to see them}

HOW TO RUN THE TESTS:
{command, e.g. `cd server && pytest` or `npx vitest run`}

Check, in this order:
1. Correctness: does the code do what the task and spec say? Trace the main path and the edge cases
   (empty input, missing sensor, declined permission, network failure, repeated calls).
2. Contracts: do endpoints, field names, feature keys and data-testids match contracts/README.md exactly?
3. Tests: run them. Do they pass? Do they actually test the behaviour, or would they pass on broken code?
   Name important cases that have no test.
4. Repo rules: files outside the owner's folders, edits to contracts/, secrets or .env values in code,
   raw video/audio/face data leaving the device, raw recordings committed, AI attribution in commits.
5. Design rules: server-randomised stimuli, capped scoring (no summing of correlated signals),
   missing test → fallback floor, no hard blocks, agent-trap wording never mentions AI/bots/agents/tests,
   accessibility (skippable tests, reduced motion, ≤ 3 colour changes per second).
6. Scope: anything added that is not in docs/PROJECT_PLAN.md.
7. Simplicity: dead code, duplication, needless complexity that will slow a 24-hour team down.

Report format:
- FINDINGS, most severe first. For each: severity (blocker / major / minor), file:line,
  what is wrong, how to reproduce or why it matters, suggested fix.
- CHECKED AND FINE: a short list of what you verified and found correct.
- TESTS: the command you ran and its result.
If you find nothing wrong, say so plainly and list what you checked. Do not invent problems.
```
