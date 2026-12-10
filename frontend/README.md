# Ulysses — frontend

Vite + React + TypeScript. The owner's UI, the LLM agent, and the chat that
drives payments against the real Ulysses smart wallet on Cardano preprod.

## Running it

From the repo root:

```bash
just frontend
```

This copies `deployments/preprod.json` (if Juan has published one) into
`frontend/public/`, installs dependencies if needed, and starts the dev
server. Without a published deployment the app still loads, showing a
"sin wallet de demo" notice instead of crashing.

**`off-chain/` must be built first** (`just build-off-chain`, or just
`just build` from the root): this frontend imports its transaction builders
as a local package (`ulysses-off-chain`, `file:../off-chain` in
`package.json`), which needs its own build (bundling the on-chain blueprint)
before anything here can import it.

Copy `.env.example` to `.env.local` for local secrets (an OpenRouter key for
the agent's LLM, and — demo only — a mnemonic to seed the agent's key in
`localStorage`). Neither ever reaches the client bundle; see
`src/server/agentRoute.ts` and `vite.config.ts`'s `envPrefix`.

## Architecture notes

- **The LLM call is proxied, not direct.** The browser calls `/api/chat`
  (same origin); a Vite dev middleware (`vite.agentPlugin.ts`) or a
  Cloudflare Pages Function (`functions/api/chat.ts`) attaches the real
  OpenRouter key server-side and forwards it. The agent's tool-calling loop
  itself (deciding when to call `pay`, etc.) runs client-side, in
  `src/agent/`.
- **Chain reads are proxied too** (`/api/chain`, `src/server/chainProxy.ts`):
  Koios's public preprod API answers CORS preflights but not the actual
  response, so a direct browser call gets blocked; this also strips a bogus
  `Authorization: Bearer undefined` header that `KoiosProvider`'s
  single-argument constructor sends, which Koios 403s on.
- **The agent's own signing key** is a `MeshWallet` from a mnemonic, held in
  the browser's `localStorage` — demo-only, acknowledged in the UI, with a
  "borrar llave" button. The owner's key is Lace (CIP-30), connected
  separately.
- **`src/ulysses/`** wraps `ulysses-off-chain`'s real builders: `context.ts`
  builds the `UlyssesContext`, `deployment.ts` validates
  `deployments/preprod.json` against its real schema (owners/threshold,
  rule-based datum, protocol fee), `rules.ts` has the pure helpers for
  freeze/cap/merchant changes (a wallet's rule list, not a flag), and
  `waitForTx.ts` polls for confirmation (browser-safe counterpart of
  `off-chain/src/node.ts`'s `waitForTx`).
