# attacks/ (owner: Tudor)

Our own red team. Results feed the attack matrix in the demo.

- `browser_use_agent.py`: browser-use + LLM (`LLM_API_KEY` in `.env`, has a spending limit)
- `smart_bot.py`: Playwright with human-like curved mouse paths
- `frame_diff.py`: frame-differencing solver for the pursuit stream
- `obs_replay.md`: OBS virtual-camera replay setup

Bots find elements by `data-testid` (see `contracts/README.md`), so they work on a dummy page now and on the real app later.
