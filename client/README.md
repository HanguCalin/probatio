# client/ (owner: Calin)

Next.js PWA for phones and laptops: test screens, raw collectors, radar chart, stage view (`app/stage`), bank scene (`app/bank`), trap rendering + X-ray mode.

- Not initialised yet. Suggested start: `npx create-next-app@latest . --ts --tailwind --app`
- Until the server is connected, use mock responses from `contracts/` (e.g. MSW).
- Camera and motion sensors need HTTPS: test on real phones through a Cloudflare Tunnel.
- Feature modules live in `lib/features/` (owner: Tudor). Import them; don't edit them.
