"""Smart bot (Playwright): our "careful attacker" for the attack matrix.

It drives a real browser like a person would: curved mouse paths with uneven steps, real key
presses with varying delays, and for the pursuit test it finds the shape with frame
differencing (inside the page) and follows it.

Modes
  naive      cursor jumps onto the shape, form filled with fill()      -> should be caught
  humanized  200 ms delay + smooth noise on the cursor, curved moves,  -> the honest limit:
             typed text with random delays                                passes the passive layer,
                                                                          pursuit catches it on err_var/overshoot

Targets the dummy/capture page by data-testid (contracts/README.md §4), so it works on the
real app once the same test ids exist there.

Usage (serve the repo root first:  python3 -m http.server 8080  from the repo root)
  python smart_bot.py --mode humanized
  python smart_bot.py --mode naive --headless
  python smart_bot.py --url https://<tunnel>/play --skip-pursuit
  python smart_bot.py --mode humanized --out run.json   then  python server_score.py run.json
  python smart_bot.py --mode humanized --stealth           hides navigator.webdriver (careful attacker)
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import random
import time

from playwright.async_api import Page, async_playwright

DEFAULT_URL = "http://localhost:8080/analysis/capture.html"

FORM = [
    ("amount-input", "1,249.90"),  # the amount the page asks for; never a whole number (hidden format-rule trap)
    ("iban-input", "DE89 3704 0044 0532 0130 00"),
    ("ref-input", "Invoice 2026-114"),
]

# Frame differencing inside the page: XOR with the previous canvas frame, box-filter, argmax.
SOLVER_JS = """
() => {
  const c = document.querySelector('[data-testid=pursuit-area]');
  if (!c) return null;
  const d = c.getContext('2d').getImageData(0, 0, 256, 256).data;
  const cur = new Uint8Array(65536);
  for (let i = 0; i < 65536; i++) cur[i] = d[i * 4] > 127 ? 1 : 0;
  const prev = window.__fdPrev; window.__fdPrev = cur;
  if (!prev) return null;
  const W = 257, ii = new Int32Array(W * W);
  let changed = 0;
  for (let y = 0; y < 256; y++) {
    let row = 0;
    for (let x = 0; x < 256; x++) { const v = cur[y * 256 + x] ^ prev[y * 256 + x]; row += v; changed += v; ii[(y + 1) * W + x + 1] = ii[y * W + x + 1] + row; }
  }
  if (changed === 0) return null; // same frame as last call
  const r = 18; let best = -1, bx = 0, by = 0;
  for (let y = 0; y < 256; y += 2) for (let x = 0; x < 256; x += 2) {
    const x0 = Math.max(0, x - r), x1 = Math.min(256, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(256, y + r + 1);
    const s = ii[y1 * W + x1] - ii[y0 * W + x1] - ii[y1 * W + x0] + ii[y0 * W + x0];
    if (s > best) { best = s; bx = x; by = y; }
  }
  const b = c.getBoundingClientRect();
  return { x: b.left + (bx / 256) * b.width, y: b.top + (by / 256) * b.height };
}
"""


class Mouse:
    """Tracks the cursor so moves can start from where it is."""

    def __init__(self, page: Page):
        self.page = page
        self.x, self.y = 400.0, 300.0

    async def curve_to(self, x: float, y: float, humanized: bool) -> None:
        if not humanized:
            await self.page.mouse.move(x, y)
            self.x, self.y = x, y
            return
        steps = random.randint(18, 35)
        cx = (self.x + x) / 2 + random.uniform(-120, 120)
        cy = (self.y + y) / 2 + random.uniform(-120, 120)
        for i in range(1, steps + 1):
            f = i / steps
            e = f * f * (3 - 2 * f)  # ease in/out
            px = (1 - e) ** 2 * self.x + 2 * (1 - e) * e * cx + e * e * x + random.gauss(0, 0.6)
            py = (1 - e) ** 2 * self.y + 2 * (1 - e) * e * cy + e * e * y + random.gauss(0, 0.6)
            await self.page.mouse.move(px, py)
            await asyncio.sleep(random.uniform(0.008, 0.02))
        self.x, self.y = x, y


async def center_of(page: Page, testid: str) -> tuple[float, float]:
    box = await page.get_by_test_id(testid).bounding_box()
    if not box:
        raise RuntimeError(f"no element with data-testid={testid}")
    return box["x"] + box["width"] * random.uniform(0.35, 0.65), box["y"] + box["height"] * random.uniform(0.35, 0.65)


async def do_pursuit(page: Page, mouse: Mouse, humanized: bool, duration_s: float = 10.5) -> None:
    await page.get_by_test_id("pursuit-area").scroll_into_view_if_needed()
    x, y = await center_of(page, "start-btn")
    await mouse.curve_to(x, y, humanized)
    await page.mouse.click(x, y)
    estimates: list[tuple[float, float, float]] = []
    nx = ny = 0.0
    start = time.perf_counter()
    while time.perf_counter() - start < duration_s:
        now = time.perf_counter()
        est = await page.evaluate(SOLVER_JS)
        if est:
            estimates.append((now, est["x"], est["y"]))
        if estimates:
            if humanized:
                # follow where the shape was 200 ms ago, plus slow wandering noise
                tgt = next((e for e in reversed(estimates) if e[0] <= now - 0.2), estimates[0])
                a = math.exp(-0.016 / 0.25)
                s = 6 * math.sqrt(1 - a * a)
                nx, ny = a * nx + s * random.gauss(0, 1), a * ny + s * random.gauss(0, 1)
                await page.mouse.move(tgt[1] + nx, tgt[2] + ny, steps=2)
            else:
                await page.mouse.move(estimates[-1][1], estimates[-1][2])
        await asyncio.sleep(0.012)


async def do_form(page: Page, mouse: Mouse, humanized: bool) -> None:
    for testid, text in FORM:
        await page.get_by_test_id(testid).scroll_into_view_if_needed()
        x, y = await center_of(page, testid)
        await mouse.curve_to(x, y, humanized)
        if humanized:
            await asyncio.sleep(random.uniform(0.1, 0.35))
            await page.mouse.click(x, y)
            await page.keyboard.type(text, delay=random.uniform(70, 160))
        else:
            await page.get_by_test_id(testid).fill(text)
    x, y = await center_of(page, "submit-btn")
    await mouse.curve_to(x, y, humanized)
    await page.mouse.click(x, y)


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--mode", choices=["naive", "humanized"], default="humanized")
    ap.add_argument("--headless", action="store_true")
    ap.add_argument("--skip-pursuit", action="store_true")
    ap.add_argument("--stealth", action="store_true", help="launch with AutomationControlled off (navigator.webdriver false)")
    ap.add_argument("--out", help="write the features as [{name, test, features}] for server_score.py")
    args = ap.parse_args()
    humanized = args.mode == "humanized"

    async with async_playwright() as p:
        flags = ["--disable-blink-features=AutomationControlled"] if args.stealth else []
        browser = await p.chromium.launch(headless=args.headless, args=flags)
        page = await browser.new_page(viewport={"width": 1280, "height": 900})
        await page.goto(args.url)
        actor = page.locator("#actor")  # only on the capture page
        if await actor.count():
            await actor.select_option("smart_bot")
        mouse = Mouse(page)
        if not args.skip_pursuit:
            await do_pursuit(page, mouse, humanized)
        await do_form(page, mouse, humanized)
        await asyncio.sleep(0.5)
        result = await page.get_by_test_id("result-card").inner_text()
        card = json.loads(result) if result.startswith("{") else result
        name = f"smart_bot/{args.mode}" + ("/headless" if args.headless else "") + ("/stealth" if args.stealth else "")
        print(json.dumps({"attack": name, "result_card": card}, indent=2))
        if args.out and not isinstance(card, dict):
            raise SystemExit(f"--out: result card has no features ({str(card)[:40]!r}); nothing written")
        if args.out:
            items = [{"name": name, "test": t, "features": f} for t, f in card.get("features", {}).items() if f]
            with open(args.out, "w") as fh:
                json.dump(items, fh, indent=2)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
