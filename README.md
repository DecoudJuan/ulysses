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
| Validators (`merchant_only`, `ulysses_admin`, `ulysses_limits`, `protocol_fee`, `big_payment_approval`, `owner_deposit`) | done, unit and property tests |
| Off-chain builders (create, pay, change rules, freeze, close, deposit) | done |
| End-to-end test on a Yaci devnet (every attack in the spec) | passing |
| Deploy on preprod | done (below) |
| Big payment approval, agent key rotation, refusal reasons | done |
| The agent can freeze its own wallet, on chain, and never unfreeze it | done |
| MCP server as an npm package (`mcp/`): quote, history, pay, x402 fetch, ask for approval, freeze | built and tested, runs from the repository; not published on npm yet |
| x402 on Cardano: paying client and a Worker with three paid services ([docs/x402-cardano.md](docs/x402-cardano.md)) | done, Worker deployed |
| Request queue between agent and owner (Worker + KV) | done, same Worker |
| Layered answer to prompt injection, end to end on a devnet with no model in the loop | passing |
| Frontend with the agent | in progress |

## Judging criteria and what we did for each

The hackathon scores five criteria, and only new work is judged. This is where to look for each one.

| Criterion | What Ulysses does | Where to check |
|---|---|---|
| **Technical execution** | Six validators that compose with the contracts-library smart wallet through its withdraw-0 rule framework, shared helpers instead of copies, reference scripts to stay under the 16 KB transaction limit, typed off-chain builders usable from Node and the browser | [`on-chain/validators/`](on-chain/validators/), [`off-chain/src/ulysses/`](off-chain/src/ulysses/) |
| **Innovation** | No agent spending policy exists on Cardano. Ulysses puts the agent's budget, merchant list and approval threshold on chain, measures value flow instead of destinations (so the agent never needs permission for its own change), and adds factory limits that bound even a stolen owner key. The business model is on chain too: a protocol fee that owners cannot remove | [`spec/ulysses.md`](spec/ulysses.md) §4, [pitch](pitch/ulysses-pitch.pdf) |
| **Completion** | Deployed on preprod and used for real: payments, a refused attack and an approved big payment are on cardanoscan. Terminal CLI for every action (the web app is in progress), `just build` and `just test` green, CI on every push | [Preprod deployment](#preprod-deployment), [`ROADMAP.md`](ROADMAP.md) |
| **Security** | A threat model that assumes the agent is compromised; every attack in the spec maps to a test that shows it fails (178 Aiken checks, a property test, and two end-to-end tests on a devnet: one runs every attack and checks which rule refused it, the other drives the MCP server with a scripted client through a prompt injection). We found and closed a flaw while building (swapping caps reset the period's budget), and an independent adversarial review found six more, all fixed with tests (A30 to A35) | [`spec/ulysses.md`](spec/ulysses.md) §7, [`SECURITY.md`](SECURITY.md) |
| **Tools** | Generated with cardano-init v0.6.1 (`--contracts-library`, Aiken, MeshJS, Yaci devnet) and its first commit; the contracts-library smart wallet, two Settings instances (wallet config and protocol fee), its `lovelace_spending_period_limit` rule and its `no_hidden_outflows` guard are used as published, through `@contracts-library/meshjs` | [What we reuse](#what-we-reuse-not-judged-and-what-is-new), the first commit of this repository |

## How it works

Pitch: [`pitch/ulysses-pitch.pdf`](pitch/ulysses-pitch.pdf) (who pays, how it earns, why now).
Roadmap and open work: [`ROADMAP.md`](ROADMAP.md).

Read the full protocol in [`spec/ulysses.md`](spec/ulysses.md): actors,
validators, transactions, invariants, and an attack-by-attack table that
points to the test proving each attack fails.

| What | Where |
|---|---|
| Ulysses validators | [`on-chain/validators/`](on-chain/validators/) (`merchant_only.ak`, `ulysses_admin.ak`, `ulysses_limits.ak`, `protocol_fee.ak`, `big_payment_approval.ak`, `owner_deposit.ak`) |
| Shared helpers and test fixtures | [`on-chain/lib/ulysses/`](on-chain/lib/ulysses/) |
| Transaction builders | [`off-chain/src/ulysses/`](off-chain/src/ulysses/) |
| Terminal CLI | [`off-chain/src/cli.ts`](off-chain/src/cli.ts) |
| MCP server for any agent | [`off-chain/src/mcp.ts`](off-chain/src/mcp.ts), packaged for npm in [`mcp/`](mcp/) |
| x402 on Cardano | [`docs/x402-cardano.md`](docs/x402-cardano.md), [`off-chain/src/ulysses/x402.ts`](off-chain/src/ulysses/x402.ts) |
| Paid demo services and the request queue (Cloudflare Worker) | [`services/`](services/) |
| A transaction read from its bytes (what the owner is shown before signing) | [`off-chain/src/ulysses/txview.ts`](off-chain/src/ulysses/txview.ts) |
| Security model | [`SECURITY.md`](SECURITY.md) |
| Cost per number of clauses | [`docs/costs.md`](docs/costs.md) |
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

New in this hackathon: the six Ulysses validators and their tests, the
`off-chain/src/ulysses/` builders, the MCP server, the x402 client and services,
the request queue, the end-to-end tests, the frontend and the agent.

The cardano-init gift card example was removed: Ulysses replaces it.

## Quick start

```bash
just build    # on-chain first (writes the blueprint), then off-chain
just test     # Aiken tests, off-chain unit tests, devnet end-to-end tests
```

`just test` starts a throwaway Yaci devnet, runs both end-to-end tests and
tears it down (about 7 minutes). For a persistent devnet while developing:
`just -f devnet/Justfile dev`.

## Network

Everything targets **preprod** (`CARDANO_NETWORK=preprod` in [`.env`](.env)).
Public networks read chain data from your own provider key, Blockfrost
(`BLOCKFROST_PROJECT_ID`) or Koios (`KOIOS_API_KEY`), or Demeter
(`DEMETER_API_KEY`); with none set, Koios without a key. See
[`off-chain/.env.example`](off-chain/.env.example).

## Preprod deployment

Deployed on 2026-12-10 with `just -f off-chain/Justfile deploy-preprod`. Full record: [`deployments/preprod.json`](deployments/preprod.json).

| Component | Address | Script hash / policy id |
|---|---|---|
| Ulysses wallet (smart wallet) | [addr_test1wzczjf0646…x6g9hy](https://preprod.cardanoscan.io/address/addr_test1wzczjf0646he9r68uzmm006c9tumqpdc8qka8tr2jtxl0lsx6g9hy) | `b02925faaeaf928f47e0b7b7bf582af9b005b8382dd3ac6a92cdf7fe` |
| Wallet config (Settings) | [addr_test1wqp6dzdkre…5fhek2](https://preprod.cardanoscan.io/address/addr_test1wqp6dzdkrehf6tsue9a6gs28c6sdrgsdaftw6s44nwjeluq5fhek2) | `03a689b61e6e9d2e1cc97ba44147c6a0d1a20dea56ed42b59ba59ff0` |
| Factory limits + reference scripts (`ulysses_limits`) | [addr_test1wp0qthfw2f…wa9lae](https://preprod.cardanoscan.io/address/addr_test1wp0qthfw2f0d27977e8s83mmyuwankzm8r396uk8nql2jfgwa9lae) | `5e05dd2e525ed578bef64f03c77b271dd9d85b38e25d72c7983ea925` |
| `ulysses_admin` |  | `96f43c5ecbf7f4e9fe96e41bfa672afa8a218dbcc265e5344bc8f5aa` |
| `owner_deposit` (depositor rule) |  | `bffe0b0027ec63672e970e0b9dda6a779243ab4bc55c57ab9a1a69cf` |
| Active rule: Cap 20 tADA per hour |  | `5ba7ad747a9ffc9bc67e6390863fb1e16df15c0d35b977ff1d2dff4b` |
| Active rule: Merchants, slot 0 (clima-api, datos-api, gpu-api) |  | `0b7dd6722584ab7f0f362ddd52877f7c1faddbbe8621f434bffc6616` |
| Active rule: Approval above 10 tADA |  | `62455d55e497fcfe9cddefdada6c395c8d7db70cd107c2483eab3126` |
| Active rule: Protocol fee (0.3 %, min 1 tADA) |  | `93146fa53b71678024ea9dae7827ea43337c6e0510490fd04307f3a4` |
| Cap menu: 5 tADA per hour (library `lovelace_spending_period_limit`) |  | `ec8cc250f97a0317cb6c2c49802b9b73800699df10525ff3330a149b` |
| Cap menu: 10 tADA per hour (library `lovelace_spending_period_limit`) |  | `157af872486b9b72dbf3d8d1fd778b4a890f1c946e8f15ed60938ec3` |
| Cap menu: 20 tADA per hour (library `lovelace_spending_period_limit`) |  | `5ba7ad747a9ffc9bc67e6390863fb1e16df15c0d35b977ff1d2dff4b` |
| Cap menu: 40 tADA per hour (library `lovelace_spending_period_limit`) |  | `1b0ef692e06ec4274179c71be5e26a407429cc8dd6d879864ff61405` |
| Cap menu: 80 tADA per hour (library `lovelace_spending_period_limit`) |  | `c4b1b16d2b201f4673a8cafb4b91197124c5a2fae4af075b09afa726` |
| Rule menu: merchant slot 0 |  | `0b7dd6722584ab7f0f362ddd52877f7c1faddbbe8621f434bffc6616` |
| Rule menu: merchant slot 1 |  | `6ce6a7d85e4a0a5c0b90186b99bee70285bd0f33ebc73ffdcfbc7d87` |
| Rule menu: merchant slot 2 |  | `61440bc0d1638a0436021b41f8b0ea9d1f0059d2152737b25644cbe8` |
| Rule menu: approval above 5 tADA |  | `e8814a22439a4371e1eb1ed245d0773b160cda306d3032c22bfa565d` |
| Rule menu: approval above 10 tADA |  | `62455d55e497fcfe9cddefdada6c395c8d7db70cd107c2483eab3126` |
| Rule menu: approval above 20 tADA |  | `5996092b166c27f28e0092ac2784867a9a64ad8efa642a8ce549261f` |
| Rule menu: approval above 50 tADA |  | `c9a3e58a3e2e5f8cf6a2a67f7cbbe46c40f7d27889bd19e1d4741501` |

The demo wallet has two owners (1 of 2), a cap of 20 tADA per hour, three merchants, approval above 10 tADA, the protocol fee and owner-only deposits. Recovery address: [addr_test1qzt8my4jz5…mckl24](https://preprod.cardanoscan.io/address/addr_test1qzt8my4jz5c4ln0k02fka0gjefn6ugr3kfepsdtq62nwgmwtn8z5cy56x5kq2apdd5vvlqczcg9g7a4l4xt57s96lv0smckl24).

On preprod: [a payment](https://preprod.cardanoscan.io/transaction/bef2ab08a213a9bad8761229f6fbb5e7abbd37017705e60a2a823ebdd5ade5ff) of 1 tADA to clima-api plus the protocol fee, and a payment to an unlisted address refused by the merchant rule. Earlier deployments (before the security review) also showed an approved big payment and payments through the MCP server.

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

> **Not on npm yet.** The package is built and tested but has not been published, so do not run
> `npx ulysses-wallet`: until this notice is gone, that name on npm is not ours. Use it from this repository.

```sh
just build-on-chain && just -f mcp/Justfile build   # builds mcp/dist/bin.js
node mcp/dist/bin.js init     # creates the agent key (a file, mode 600) and prints its address
```

```json
{ "mcpServers": { "ulysses": { "command": "node", "args": ["/path/to/ulysses/mcp/dist/bin.js"] } } }
```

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
