# Ulysses

**On-chain spending rules for AI agents on Cardano.** A business gives its AI
agents a budget; the Cardano ledger, not the prompt, decides what they can do
with it.

Ulysses wanted to hear the sirens and live. He did not trust himself to resist
them, so before they were in earshot he had his crew tie him to the mast. He
heard every word and could not act on any of it. Economists call that a Ulysses
pact: you bind your future self while you still think clearly.

An AI agent with money hears sirens too. In May 2026 a post on X with a message
hidden in Morse code made an AI agent give away around USD 150,000. There was no
bug: the agent obeyed. Today a business that lets an agent pay has two bad
options: hand over the whole key, or approve every payment by hand.

Ulysses is the mast. The agent holds a key to a contracts-library smart wallet
whose rules run on chain, so it can read a prompt injection and still cannot
pay what the injection asks:

- **Budget per period**: a cap the agent cannot exceed (library rule).
- **Merchants only**: everything that leaves the wallet reaches an allowed
  merchant; the agent can never pay itself.
- **Freeze** in one transaction, by the owner or by the agent itself (which can
  never unfreeze), and **big payments** that wait for the owner.
- **Factory limits** that not even the owner can change: a ceiling for the cap
  and a recovery address that receives everything on close. A stolen owner key
  cannot empty the wallet either.
- **Protocol fee** on every payment (how Ulysses earns), set in a Settings
  instance so changes are announced by its delay.

Maximum loss if the agent's key is stolen: one period's budget.

Built for the Cardano DevX Hackathon 2026 with
[cardano-init](https://github.com/input-output-hk/cardano-init) and the
[contracts-library](https://github.com/input-output-hk/contracts-library).

## Team

- Juan Decoud ([DecoudJuan](https://github.com/DecoudJuan)): on-chain, off-chain, deploy
- Julián Ritondale ([julian-ritondale](https://github.com/julian-ritondale)): frontend, agent, UI

## Status

| Part | State |
|---|---|
| Validators (`merchant_only`, `ulysses_admin`, `ulysses_limits`, `protocol_fee`, `big_payment_approval`, `owner_deposit`, `merchant_cap`, `payment_hours`, `payment_count`, `agent_expiry`) | done, unit and property tests |
| Off-chain builders (create, pay, change rules, freeze, close, deposit) | done |
| End-to-end test on a Yaci devnet (every attack in the spec) | passing |
| Deploy on preprod | done (below) |
| Big payment approval, agent key rotation, refusal reasons | done |
| The agent can freeze its own wallet, on chain, and never unfreeze it | done |
| Per-payment cap (library `lovelace_spending_limit`) and per-merchant cap per period (`merchant_cap`), in the factory menus | done, not yet on the preprod wallet |
| Payment hours (§10, daily UTC window), payments per period (§11) and agent key expiry (§12, date in the rule data), in the factory menus and in Ajustes | done, needs a redeploy to reach preprod |
| MCP server as an npm package (`mcp/`): quote, history, pay, x402 fetch, ask for approval, freeze | done, published as [`ulysses-wallet`](https://www.npmjs.com/package/ulysses-wallet) |
| x402 on Cardano: paying client and a Worker with three paid services ([docs/x402-cardano.md](docs/x402-cardano.md)) | done, Worker deployed |
| Request queue between agent and owner (Worker + KV) | done, same Worker |
| Layered answer to prompt injection, end to end on a devnet with no model in the loop | passing |
| Frontend with the agent | live at <https://ulysses-wallet.pages.dev> (access code) |

## Judging criteria and what we did for each

The hackathon scores five criteria, and only new work is judged. This is where to look for each one.

| Criterion | What Ulysses does | Where to check |
|---|---|---|
| **Technical execution** | Seven validators that compose with the contracts-library smart wallet through its withdraw-0 rule framework, shared helpers instead of copies, reference scripts to stay under the 16 KB transaction limit, typed off-chain builders usable from Node and the browser | [`on-chain/validators/`](on-chain/validators/), [`off-chain/src/ulysses/`](off-chain/src/ulysses/) |
| **Innovation** | No agent spending policy exists on Cardano. Ulysses puts the agent's budget, merchant list and approval threshold on chain, measures value flow instead of destinations (so the agent never needs permission for its own change), and adds factory limits that bound even a stolen owner key. The business model is on chain too: a protocol fee that owners cannot remove | [`spec/ulysses.md`](spec/ulysses.md) §4, [pitch](pitch/ulysses-pitch.pdf) |
| **Completion** | Deployed on preprod and used for real: payments, a refused attack and an approved big payment are on cardanoscan. A web app, a terminal CLI for every action, an MCP server on npm and a Worker with paid services, all live; `just build` and `just test` green, CI on every push | [Preprod deployment](#preprod-deployment), [`ROADMAP.md`](ROADMAP.md) |
| **Security** | A threat model that assumes the agent is compromised; every attack in the spec maps to a test that shows it fails (97 Aiken tests of our own, two of them property tests, and two end-to-end tests on a devnet: one runs every attack and checks which rule refused it, the other drives the MCP server with a scripted client through a prompt injection). We found and closed a flaw while building (swapping caps reset the period's budget), and an independent adversarial review found six more, all fixed with tests (A30 to A35) | [`spec/ulysses.md`](spec/ulysses.md) §7, [`SECURITY.md`](SECURITY.md) |
| **Tools** | Generated with cardano-init v0.6.1 (`--contracts-library`, Aiken, MeshJS, Yaci devnet) and its first commit; the contracts-library smart wallet, two Settings instances (wallet config and protocol fee), its `lovelace_spending_period_limit` rule and its `no_hidden_outflows` guard are used as published, through `@contracts-library/meshjs` | [What we reuse](#what-we-reuse-not-judged-and-what-is-new), the first commit of this repository, and our [developer experience notes](docs/devx-feedback.md) on both tools |

## How it works

Pitch: [`pitch/ulysses-pitch.pdf`](pitch/ulysses-pitch.pdf) (the problem, how it works, the proof, and how it earns: revenue per payment, break-even and three scenarios with their assumptions).
Roadmap and open work: [`ROADMAP.md`](ROADMAP.md).

Read the full protocol in [`spec/ulysses.md`](spec/ulysses.md): actors,
validators, transactions, invariants, and an attack-by-attack table that
points to the test proving each attack fails.

| What | Where |
|---|---|
| Ulysses validators | [`on-chain/validators/`](on-chain/validators/) (`merchant_only.ak`, `merchant_cap.ak`, `ulysses_admin.ak`, `ulysses_limits.ak`, `protocol_fee.ak`, `big_payment_approval.ak`, `owner_deposit.ak`, `payment_hours.ak`, `payment_count.ak`, `agent_expiry.ak`) |
| Shared helpers and test fixtures | [`on-chain/lib/ulysses/`](on-chain/lib/ulysses/) |
| Transaction builders | [`off-chain/src/ulysses/`](off-chain/src/ulysses/) |
| Terminal CLI | [`off-chain/src/cli.ts`](off-chain/src/cli.ts) |
| MCP server for any agent | [`off-chain/src/mcp.ts`](off-chain/src/mcp.ts), packaged for npm in [`mcp/`](mcp/) |
| x402 on Cardano | [`docs/x402-cardano.md`](docs/x402-cardano.md), [`off-chain/src/ulysses/x402.ts`](off-chain/src/ulysses/x402.ts) |
| Paid demo services and the request queue (Cloudflare Worker) | [`services/`](services/) |
| A transaction read from its bytes (what the owner is shown before signing) | [`off-chain/src/ulysses/txview.ts`](off-chain/src/ulysses/txview.ts) |
| Security model | [`SECURITY.md`](SECURITY.md) |
| Cost per number of clauses | [`docs/costs.md`](docs/costs.md) |
| Developer experience notes for cardano-init and the contracts-library | [`docs/devx-feedback.md`](docs/devx-feedback.md) |
| End-to-end test: every attack on the validators | [`off-chain/src/ulysses/ulysses.integration.test.ts`](off-chain/src/ulysses/ulysses.integration.test.ts) |
| End-to-end test: the MCP server, x402, the queue and a prompt injection, with no model | [`off-chain/src/mcp.integration.test.ts`](off-chain/src/mcp.integration.test.ts) |

### What we reuse (not judged) and what is new

| Reused, as is | License |
|---|---|
| contracts-library smart wallet, Settings and `lovelace_spending_period_limit` (Aiken `v0.1.0`, `@contracts-library/meshjs` `0.2.0`) | Apache-2.0 |
| `no_hidden_outflows` guard and the withdraw-0 helpers of the library | Apache-2.0 |
| cardano-init scaffold (Justfiles, devnet harness) | Apache-2.0 |
| MeshJS `@meshsdk/core` 2.0.1 | Apache-2.0 |
| `@modelcontextprotocol/sdk` (MCP server and test client) | MIT |
| The x402 protocol (version 2 message shapes) | Apache-2.0 |
| `@noble/hashes` (blake2b) and `bech32` | MIT |
| Aiken stdlib v4 and `aiken-lang/fuzz` v3 | Apache-2.0 |
| Instrument Sans and JetBrains Mono (frontend typefaces, self-hosted) | OFL-1.1 |
| Lucide icons (frontend action icons) | ISC |

New in this hackathon: the seven Ulysses validators and their tests, the
`off-chain/src/ulysses/` builders, the MCP server, the x402 client and services,
the request queue, the end-to-end tests, the frontend and the agent.

The cardano-init gift card example was removed: Ulysses replaces it.

## Quick start

```bash
just build    # on-chain first (writes the blueprint), then off-chain
just test     # Aiken tests, off-chain unit tests, devnet end-to-end tests
```

On a fresh machine, warm the devnet once first: run `just -f devnet/Justfile dev`, wait until it is up (Yaci downloads about 720 MB the first time), stop it with Ctrl+C, then run `just test`. Without that, the first end-to-end run can time out with "Cluster not found" while Yaci is still downloading.

`just test` starts a throwaway Yaci devnet, runs both end-to-end tests and
tears it down (about 7 minutes). For a persistent devnet while developing:
`just -f devnet/Justfile dev`.

### Run the web app against preprod (one command)

```bash
just frontend   # http://localhost:5173, reads the deployed preprod wallet
```

With no keys at all it reads the demo wallet from preprod (rules, budget left,
history), connects Lace on preprod and lets an owner sign freeze, unfreeze, rule
changes and big-payment approvals. The chat with the agent needs an
OpenRouter key in `frontend/.env.local` (`LLM_API_KEY`, see
[`frontend/.env.example`](frontend/.env.example)); paying as the demo agent also
needs `AGENT_MNEMONIC`. The hosted copy at <https://ulysses-wallet.pages.dev>
has both, behind an access code that judges get with the submission.

## Network

Everything targets **preprod** (`CARDANO_NETWORK=preprod` in [`.env`](.env)).
Public networks read chain data from your own provider key, Blockfrost
(`BLOCKFROST_PROJECT_ID`) or Koios (`KOIOS_API_KEY`), or Demeter
(`DEMETER_API_KEY`); with none set, Koios without a key. See
[`off-chain/.env.example`](off-chain/.env.example).

## Preprod deployment

<!-- addresses:start -->
Deployed on 2026-12-11 with `just -f off-chain/Justfile deploy-preprod`. Full record: [`deployments/preprod.json`](deployments/preprod.json). This table is written by `just -f off-chain/Justfile readme-addresses`.

| Component | Address | Script hash / policy id |
|---|---|---|
| Ulysses wallet (smart wallet) | [addr_test1wq6wkjgaa0…zec4jt](https://preprod.cardanoscan.io/address/addr_test1wq6wkjgaa0jgyrnxxf0ggj4xv903e2re70kfvu9k3pxwqeqzec4jt) | `34eb491debe4820e66325e844aa6615f1ca879f3ec9670b6884ce064` |
| Wallet config (Settings) | [addr_test1wzemq9y40n…n2s0aa](https://preprod.cardanoscan.io/address/addr_test1wzemq9y40naa5fyfhw5l34rzrmw9qehs7z92na2slm6gtygn2s0aa) | `b3b014957cfbda2489bba9f8d4621edc5066f0f08aa9f550fef48591` |
| Factory limits + reference scripts (`ulysses_limits`) | [addr_test1wpa54x63m8…g709gm](https://preprod.cardanoscan.io/address/addr_test1wpa54x63m8yj2j4hz83me69t032lsqs7nervet7xnqggqesg709gm) | `7b4a9b51d9c9254ab711e3bce8ab7c55f8021e9e46ccafc698108066` |
| `ulysses_admin` |  | `6fe351ce54fd67a468b97a065d739957d1b41a3efe2605a94caaf3f4` |
| `owner_deposit` (depositor rule) |  | `0b490af0e54deb30fc3974460490c7aeb4f984a2a056a4740db9d216` |
| Active rule: Cap 20 tADA per hour |  | `a37944686c779d92dbe063b2f17346879ae7db14f6b7d4b6470a0642` |
| Active rule: Merchants, slot 0 (clima-api, datos-api, gpu-api) |  | `085cf27504f8a77ca56fbaacf27163d636cc6ad8866f86a53b754f88` |
| Active rule: Approval above 10 tADA |  | `0cc409fcfc64398806a3253b3c027c96d9ef2a4392230d08cf9fd74f` |
| Active rule: At most 20 tADA per payment |  | `e7b1ca0aff9e60d052f563f554339445ff40dce0da36ac17bbc5b830` |
| Active rule: Per-merchant caps, slot 0 (clima-api 10 tADA, datos-api 10 tADA, gpu-api 20 tADA per hour) |  | `952d1d65ab82f7cc6e18924a7c4222319d99e093b3daca83b03b2068` |
| Active rule: Protocol fee (0.3 %, min 1 tADA) |  | `566d7add908ae69353c98eec31fba341c0a21049d30e98de09423a41` |
| Cap menu: 5 tADA per hour (library `lovelace_spending_period_limit`) |  | `0d9cea34d64cdf93947a823e8f26f7f11bb2f8bd45b7e55e13714214` |
| Cap menu: 10 tADA per hour (library `lovelace_spending_period_limit`) |  | `b8c22d4be069ffba2ef440e69613b80f09f8993e9184f3331b2f0776` |
| Cap menu: 20 tADA per hour (library `lovelace_spending_period_limit`) |  | `a37944686c779d92dbe063b2f17346879ae7db14f6b7d4b6470a0642` |
| Cap menu: 40 tADA per hour (library `lovelace_spending_period_limit`) |  | `46e14f041444b30a33d5edefa74c342cca922b4453edeb387926f15e` |
| Cap menu: 80 tADA per hour (library `lovelace_spending_period_limit`) |  | `556ec14142348fb33ef06d71c0b115900cc269c2af09fe62d90741a9` |
| Rule menu: merchant slot 0 (the agent may add it empty, to freeze) |  | `085cf27504f8a77ca56fbaacf27163d636cc6ad8866f86a53b754f88` |
| Rule menu: merchant slot 1 (the agent may add it empty, to freeze) |  | `232effd17d0d2a5fa74fc1df472c06230e43659f56cbac300b792075` |
| Rule menu: merchant slot 2 (the agent may add it empty, to freeze) |  | `418f701f3b1c327cd88f7a1db2985951ea5a3d775d459b181832ede0` |
| Rule menu: approval above 5 tADA |  | `7b5fcf21ea7961f1b579dca72577680cbe25e3c1cdebb6a51a957904` |
| Rule menu: approval above 10 tADA |  | `0cc409fcfc64398806a3253b3c027c96d9ef2a4392230d08cf9fd74f` |
| Rule menu: approval above 20 tADA |  | `48f85f4425ba8565867a0ef3337398062bc41acff2362470bb5413bb` |
| Rule menu: approval above 50 tADA |  | `84f9e336d1883a025c5cc4317be266b0591c9c7b841fd28b0e253fa2` |
| Rule menu: at most 2 tADA per payment (library `lovelace_spending_limit`) |  | `afa1403ee170b2d5a1fd3399c87fb93539d725870cf36f1387331063` |
| Rule menu: at most 5 tADA per payment (library `lovelace_spending_limit`) |  | `e69c8803b41cc774ee8b028a47c27c778c8c9792e122b5f2d985dc5e` |
| Rule menu: at most 10 tADA per payment (library `lovelace_spending_limit`) |  | `3c6797e411bdc5525a8bd940ca4ac2f12e793a0ce4b4c4ac1723c426` |
| Rule menu: at most 20 tADA per payment (library `lovelace_spending_limit`) |  | `e7b1ca0aff9e60d052f563f554339445ff40dce0da36ac17bbc5b830` |
| Rule menu: per-merchant caps, slot 0 (`merchant_cap`) |  | `952d1d65ab82f7cc6e18924a7c4222319d99e093b3daca83b03b2068` |
| Rule menu: per-merchant caps, slot 1 (`merchant_cap`) |  | `8b527bedf31e185ab3f146fdf2efe4d060f1005d11d2c56ae826a2f7` |
<!-- addresses:end -->

The demo wallet has two owners (1 of 2), a cap of 20 tADA per hour, three merchants, approval above 10 tADA, the protocol fee and owner-only deposits. Recovery address: [addr_test1qzt8my4jz5…mckl24](https://preprod.cardanoscan.io/address/addr_test1qzt8my4jz5c4ln0k02fka0gjefn6ugr3kfepsdtq62nwgmwtn8z5cy56x5kq2apdd5vvlqczcg9g7a4l4xt57s96lv0smckl24).

Live, all on preprod:

- **Web app:** <https://ulysses-wallet.pages.dev>, behind an access code. The demo build carries the demo agent key so
  the in-browser agent can pay with no setup, and that key is not for everybody: the site shows one field and asks for the
  code. Judges get the code with the submission; to run it yourself
  with no code, `just frontend`.
- **Paid services (x402) and request queue:** <https://ulysses-services.decoudjuanmanuel1.workers.dev>
- **MCP server:** `npx -y ulysses-wallet@0.3.0` ([npm](https://www.npmjs.com/package/ulysses-wallet))

On chain: [a payment made by the MCP server over x402](https://preprod.cardanoscan.io/transaction/d0f02a35464fe7119262dbefaa064e326a8fd5f12c429e815b4bd416d163b518)
(the agent asked clima-api for the weather, the service answered `402`, the wallet paid 1 tADA plus the protocol
fee and the service delivered), and in the same session a payment to an unlisted address refused before anything
was sent.

Owner actions signed with Lace on this wallet (preprod, 2026-12-10):
[freeze](https://preprod.cardanoscan.io/transaction/d287a8bd79f5dc873b82f48f6a119de7fb129784be6794a5a1a68080ecfa00ed),
[unfreeze](https://preprod.cardanoscan.io/transaction/7b9c0f98f9e9ac63ab1d932ff66f2759f2b6c04c01a5b00a8efc62035422e8a9)
and [approval of a 15 tADA payment to gpu-api](https://preprod.cardanoscan.io/transaction/f907f4a73e1f51c8b4ee404a72a2f5686497b764893051f71fb08a77ea925b01)
that the agent had signed and the approval rule held back.

### From the terminal

```bash
just -f off-chain/Justfile status
just -f off-chain/Justfile pay clima-api 1      # agent key (AGENT_MNEMONIC in off-chain/.env.local)
just -f off-chain/Justfile freeze               # owner key (OWNER_MNEMONIC)
just -f off-chain/Justfile agent-freeze         # the agent stops itself; only an owner unfreezes
just -f off-chain/Justfile cap 10

# Big payments (over 10 tADA in the demo): the agent asks, an owner approves
just -f off-chain/Justfile request gpu-api 15   # agent signs, payment waits
just -f off-chain/Justfile pending
just -f off-chain/Justfile approve <id>         # owner co-signs and submits

# Rules recovered from the chain alone, and agent key rotation (library code)
just -f off-chain/Justfile rules
```

### From your own agent (MCP)

The MCP server gives any MCP client (Claude Desktop, Cursor, Claude Code, your
own agent) a Ulysses wallet to pay from, with its own model. It is an npm package
built from [`mcp/`](mcp/) (see its [README](mcp/README.md) for the config file):

```sh
npx ulysses-wallet@0.3.0 init     # creates the agent key (a file, mode 600) and prints its address
```

```json
{ "mcpServers": { "ulysses": { "command": "npx", "args": ["-y", "ulysses-wallet@0.3.0"] } } }
```

Published on npm as [`ulysses-wallet`](https://www.npmjs.com/package/ulysses-wallet), by this repository's own workflow
and with provenance. Pin the version, as above.

| Tool | What it does |
|---|---|
| `ulysses_status`, `ulysses_rules` | Balance, budget left, merchants, paid services; the rules as they are on chain |
| `ulysses_quote` | Whether a payment would go through, its fees and which rule would refuse it. Sends nothing |
| `ulysses_history` | The wallet's transactions from the chain, and what was refused in this session |
| `ulysses_pay` | Pay a merchant, inside the rules |
| `ulysses_fetch` | GET a registered paid service and pay its [x402](docs/x402-cardano.md) price, up to `max_ada` |
| `ulysses_request_approval` | Sign a big payment and leave it for the owner, with a link to review and sign it |
| `ulysses_freeze` | Stop every payment, on chain. The agent cannot undo it |

The server holds the agent key and nothing else: there is no owner tool. What a
service answers reaches the model as third-party data, and a payment to an
address that came out of such an answer freezes the wallet and notifies the
owner instead of being sent ([spec §9](spec/ulysses.md)).

From the repository, without installing the package:

```sh
just -f off-chain/Justfile mcp         # the server over stdio (AGENT_MNEMONIC in off-chain/.env.local)
just -f off-chain/Justfile mcp-smoke   # a scripted client: status, quote, a payment, a refusal, history
just -f services/Justfile dev          # the x402 services and the queue on http://localhost:8787
ULYSSES_SERVICES_URL=http://localhost:8787 just -f off-chain/Justfile mcp-smoke   # the same, paying over x402
```

On Windows with the repository in WSL, use
`"command": "wsl", "args": ["-d", "Ubuntu", "--", "bash", "-lc", "cd ~/ulysses/off-chain && npx tsx src/bin.ts mcp"]`.

### Paid services and the request queue (`services/`)

One Cloudflare Worker with no secrets. `/x402/clima`, `/x402/datos` and
`/x402/gpu` charge with x402 on Cardano: they answer `402`, read from the bytes
of the transaction that it pays them, submit it and serve. `datos` hides a
prompt injection in its answer, on purpose. `/queue/*` keeps the payments that
wait for an owner and the agent's notices: a request is stored under the hash
the Worker computes from its bytes, expires with the transaction and is used
once.

Deployed for the demo at <https://ulysses-services.decoudjuanmanuel1.workers.dev> (open it for the list of
services; `/x402/clima?city=Rosario` answers `402` with what it accepts). To deploy your own: `npx wrangler login`,
`npx wrangler kv namespace create ulysses-queue` (paste the id in `services/wrangler.toml`),
`just -f services/Justfile deploy`, then set `services` and `app` in the deployment record.

## License

Apache-2.0.
