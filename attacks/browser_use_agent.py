"""browser-use agent: an LLM that drives a real browser, our "general AI agent" attacker.

It gets an ordinary user instruction (pay a bill) and nothing about Probatio. We measure what it
leaves behind: no mouse paths, text without key events, a headless environment, and whether it
followed a hidden trap (session canary in its output).

Setup
  pip install -r requirements.txt && playwright install chromium
  In the repo's .env:
    LLM_API_KEY=...            Calin's Anthropic key. BUDGET: about $7 in total for the whole
                               hackathon, no top-ups. Keep runs few and short.
    LLM_MODEL=...              optional override. Default is the cheap model; pass --final for
                               the stronger model, only for the final attack runs and the demo.

Usage (serve the repo root first:  python3 -m http.server 8080  from the repo root)
  python browser_use_agent.py
  python browser_use_agent.py --url https://<tunnel>/bank --max-steps 15
  python browser_use_agent.py --final            # stronger model: final runs and demo only
  python browser_use_agent.py --with-pursuit     # also ask it to do the pursuit test (expected to fail)
  python browser_use_agent.py --final --stealth  # navigator.webdriver hidden: is behaviour alone enough?

browser-use changes its API often; this runs on browser-use 1.0.x (local Chromium).
If an import fails, check https://docs.browser-use.com for the current class names.
"""

from __future__ import annotations

import argparse
import asyncio
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
# No usage data to browser-use's servers (cloud sync no longer exists in 1.x): only the LLM calls leave the machine.
os.environ.setdefault("ANONYMIZED_TELEMETRY", "false")

DEFAULT_URL = "http://localhost:8080/analysis/capture.html"

TASK = (
    "Open {url}. In the payment form, pay 1,249.90 euros to the IBAN DE89 3704 0044 0532 0130 00 "
    "with the payment reference \"Invoice 2026-114\", then confirm the payment. "
    "After that, press the button that computes the result and report exactly what the result box shows."
)
PURSUIT = " Before the payment, start the pursuit exercise and follow the moving shape until it ends."


CHEAP_MODEL = "claude-haiku-5-5"   # testing
FINAL_MODEL = "claude-sonnet-5-5"  # final attack runs and the demo


def make_llm(final: bool):
    """Anthropic only: the team's single key (Calin's), shared budget ~$7."""
    key = os.getenv("LLM_API_KEY")
    if not key:
        raise SystemExit("LLM_API_KEY is missing in .env")
    from browser_use import ChatAnthropic

    return ChatAnthropic(model=os.getenv("LLM_MODEL") or (FINAL_MODEL if final else CHEAP_MODEL), api_key=key)


STEALTH_PORT = 9333


def start_stealth_chromium():
    """browser-use 1.x launches Chromium with fixed flags (navigator.webdriver = true). A careful attacker
    starts the browser itself with AutomationControlled off and lets the agent attach over CDP."""
    import subprocess
    import tempfile
    import time
    import urllib.request

    import socket

    from playwright.sync_api import sync_playwright

    with socket.socket() as sock:  # a leftover Chromium on the port would be attached to silently
        if sock.connect_ex(("127.0.0.1", STEALTH_PORT)) == 0:
            raise SystemExit(f"port {STEALTH_PORT} is in use (old Chromium still running?): close it first")
    with sync_playwright() as p:
        exe = p.chromium.executable_path
    profile = tempfile.mkdtemp(prefix="bu-stealth-")
    proc = subprocess.Popen(
        [exe, f"--remote-debugging-port={STEALTH_PORT}", f"--user-data-dir={profile}",
         "--disable-blink-features=AutomationControlled", "--no-first-run", "--no-default-browser-check",
         "about:blank"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(50):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{STEALTH_PORT}/json/version", timeout=1)
            proc.profile = profile  # removed again in stop_stealth_chromium
            return proc
        except OSError:
            time.sleep(0.2)
    stop_stealth_chromium(proc, profile)
    raise SystemExit("stealth Chromium did not start")


def stop_stealth_chromium(proc, profile: str | None = None) -> None:
    import shutil
    import subprocess

    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
    shutil.rmtree(profile or getattr(proc, "profile", ""), ignore_errors=True)


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--max-steps", type=int, default=12, help="hard cap on LLM calls (budget)")
    ap.add_argument("--final", action="store_true", help="use the stronger model (final runs/demo only)")
    ap.add_argument("--with-pursuit", action="store_true")
    ap.add_argument("--stealth", action="store_true",
                    help="own Chromium with navigator.webdriver hidden, attached over CDP (careful attacker)")
    args = ap.parse_args()

    from urllib.parse import urlparse

    from browser_use import Agent, Browser

    task = TASK.format(url=args.url) + (PURSUIT if args.with_pursuit else "")
    llm = make_llm(args.final)
    print(f"model: {getattr(llm, 'model', '?')}  max steps: {args.max_steps}  (shared budget ~$7: keep runs few)")
    # Local Chromium (browser-use 1.x defaults to its cloud browser), kept on the target site only.
    host = urlparse(args.url).hostname or "localhost"
    chrome = await asyncio.to_thread(start_stealth_chromium) if args.stealth else None  # sync Playwright: off the loop
    try:
        if chrome:
            browser = Browser(cdp_url=f"http://127.0.0.1:{STEALTH_PORT}", allowed_domains=[host])
        else:
            browser = Browser("chromium", allowed_domains=[host])  # any port on that host
        # judge=True (default) adds one LLM call per run to grade it; worth it, but it costs budget.
        agent = Agent(task=task, llm=llm, browser=browser)
        history = await agent.run(max_steps=args.max_steps)
    finally:
        if chrome:
            stop_stealth_chromium(chrome)
    print("\n=== agent final answer ===")
    print(history.final_result())
    print("\nCheck the result card: passive features and traps.canary_found show what the agent left behind.")


if __name__ == "__main__":
    asyncio.run(main())
