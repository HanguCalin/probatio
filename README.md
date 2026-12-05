# Probatio

*Probatio*: Latin for "the proof". ***Errare humanum est*, to err is human.**

A general "are you human?" engine for the Deutsche Bank hackathon "ESTI UMAN? CAPTCHA is dead, prove it another way". Short, server-randomised live tests and silent background signals produce one explainable humanness score, raced live against AI bots.

> In 2080 you can't prove you're human. You can only make faking it expensive and make someone accountable.

## Start here

1. [docs/DECISIONS.md](docs/DECISIONS.md): what we decided and why
2. [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md): scope, architecture, test specs, scoring, timeline
3. [docs/TASKS.md](docs/TASKS.md): your checklist
4. [contracts/README.md](contracts/README.md): the API, feature and bot contracts we all build against

## Repo layout

| Folder | What | Owner |
| --- | --- | --- |
| `client/` | Next.js PWA: tests, collectors, stage view, bank scene | Calin |
| `client/lib/features/` | Pure JS feature modules | Tudor |
| `server/` | FastAPI + WebSocket + Neon: sessions, scoring, passkeys | Matei (frame streamer: Calin) |
| `attacks/` | browser-use agent, smart bot, frame-diff solver, OBS replay | Tudor |
| `analysis/` | Capture page, calibration notebook | Tudor |
| `contracts/` | Shared data shapes | All (change only by agreement) |
| `docs/` | Plan, handoff, tasks, research | All |

## Setup

1. Copy `.env.example` to `.env` and fill in the values you were sent privately. Never commit `.env`.
2. Follow the README in your folder.
3. Using an AI agent? It follows [AGENTS.md](AGENTS.md). Keep your own session handoff in `handoffs/<name>.md` (git-ignored; template: [docs/HANDOFF_TEMPLATE.md](docs/HANDOFF_TEMPLATE.md)).
