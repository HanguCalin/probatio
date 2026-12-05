# client/ (owner: Calin)

Next.js 16 + Tailwind 4 PWA for phones and laptops: `/play` (the check), `/stage` (projector view), `/bank` (bank scene). Design system: `DESIGN.md`; product brief: `PRODUCT.md`.

## Run

```bash
cd client
npm ci
npm run dev          # http://localhost:3000/play
npm run lint
npm run build        # also type-checks
```

## Server connection

- Set `NEXT_PUBLIC_API_BASE_URL` (name from the root `.env.example`, e.g. `http://localhost:8000`) in **`client/.env.local`**: Next reads env files from `client/`, not from the repo root.
- Unset in development: `/play` uses a local mock session (and warns in the console). A production build without it shows "We couldn't start the check".
- Shapes come from `contracts/README.md`; the TypeScript copies are in `lib/api/types.ts`.

## Phones

- Camera and motion sensors need HTTPS: `cloudflared tunnel --url http://localhost:3000`, then open `<random>.trycloudflare.com/play`. `next.config.ts` allows `*.trycloudflare.com` dev origins, otherwise buttons do nothing on the phone.

## Feature modules

`lib/features/` belongs to Tudor. Import them; don't edit them.
