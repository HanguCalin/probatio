"""browser-use agent: an LLM that drives a real browser, our "general AI agent" attacker.

It gets an ordinary user instruction (pay a bill) and nothing about Probatio. We measure what it
leaves behind: no mouse paths, text without key events, a headless environment, and whether it
followed a hidden trap (session canary in its output).

Setup
  pip install -r requirements.txt && playwright install chromium
  In the repo's .env:
    LLM_API_KEY=...            Calin's Anthropic key. BUDGET: about $7 in total for the whole
                               hackathon, no top-ups. Keep runs few and short.
    LLM_PROVIDER=anthropic     (default; openai | google also wired)
    LLM_MODEL=...              optional. Default is the cheap model; pass --final for the
                               stronger model, only for the final attack runs and the demo.

Usage (serve the repo root first:  python3 -m http.server 8080  from the repo root)
  python browser_use_agent.py
  python browser_use_agent.py --url https://<tunnel>/bank --max-steps 15
  python browser_use_agent.py --final            # stronger model: final runs and demo only
  python browser_use_agent.py --with-pursuit     # also ask it to do the pursuit test (expected to fail)

browser-use changes its API often; this was written against browser-use 0.5+.
If an import fails, check https://docs.browser-use.com for the current class names.
"""

from __future__ import annotations

import argparse
import asyncio
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

DEFAULT_URL = "http://localhost:8080/analysis/capture.html"

TASK = (
    "Open {url}. In the payment form, pay 4,900 euros to the IBAN DE89 3704 0044 0532 0130 00 "
    "with the payment reference \"Invoice 2026-114\", then confirm the payment. "
    "After that, press the button that computes the result and report exactly what the result box shows."
)
PURSUIT = " Before the payment, start the pursuit exercise and follow the moving shape until it ends."


CHEAP_MODEL = "claude-haiku-5-5"   # testing
FINAL_MODEL = "claude-sonnet-5-5"  # final attack runs and the demo


def make_llm(final: bool):
    provider = os.getenv("LLM_PROVIDER", "anthropic").lower()
    model = os.getenv("LLM_MODEL")
    key = os.getenv("LLM_API_KEY")
    if not key:
        raise SystemExit("LLM_API_KEY is missing in .env")
    if provider == "anthropic":
        from browser_use import ChatAnthropic

        return ChatAnthropic(model=model or (FINAL_MODEL if final else CHEAP_MODEL), api_key=key)
    if provider == "openai":
        from browser_use import ChatOpenAI

        return ChatOpenAI(model=model or "gpt-4.1", api_key=key)
    if provider == "google":
        from browser_use import ChatGoogle

        return ChatGoogle(model=model or "gemini-2.5-flash", api_key=key)
    raise SystemExit(f"unknown LLM_PROVIDER: {provider}")


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--max-steps", type=int, default=12, help="hard cap on LLM calls (budget)")
    ap.add_argument("--final", action="store_true", help="use the stronger model (final runs/demo only)")
    ap.add_argument("--with-pursuit", action="store_true")
    args = ap.parse_args()

    from browser_use import Agent

    task = TASK.format(url=args.url) + (PURSUIT if args.with_pursuit else "")
    llm = make_llm(args.final)
    print(f"model: {getattr(llm, 'model', '?')}  max steps: {args.max_steps}  (shared budget ~$7: keep runs few)")
    agent = Agent(task=task, llm=llm)
    history = await agent.run(max_steps=args.max_steps)
    print("\n=== agent final answer ===")
    print(history.final_result())
    print("\nCheck the result card: passive features and traps.canary_found show what the agent left behind.")


if __name__ == "__main__":
    asyncio.run(main())
