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

- **Finer clauses** the owner can switch on: a cap per payment, a budget per
  merchant, payment hours (UTC), a payment count per period and an expiry date
  for the agent key.

Maximum loss if the agent's key is stolen: one period's budget.

## Links

| What | Where |
|---|---|
| Landing | <https://ulysses-wallet.pages.dev> |
| Demo app (access code in the submission form) | <https://demo-ulysses-wallet.pages.dev> |
| MCP server on npm | [`npx ulysses-wallet@0.5.2`](https://www.npmjs.com/package/ulysses-wallet) |
| Your own wallet in one command | `npx ulysses-wallet create --owner <your Lace address>` ([below](#create-your-own-wallet)) |
| Pitch | [English](pitch/ulysses-pitch.pdf), [Spanish](pitch/ulysses-pitch.es.pdf) |
| Spec and security | [`spec/ulysses.md`](spec/ulysses.md), [`SECURITY.md`](SECURITY.md) |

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
| Per-payment cap (library `lovelace_spending_limit`, §8) and per-merchant cap per period (`merchant_cap`, §9), in the factory menus | done, on the preprod wallet |
| Payment hours (§10, daily UTC window), payments per period (§11) and agent key expiry (§12, date in the rule data), in the factory menus and in the app's settings | done, on the preprod wallet (redeployed 2026-12-12) |
| Chained agent payments: the next payment is built on the outputs of the previous one, without waiting for a block | done, three payments in 16.5 s on preprod |
| MCP server as an npm package (`mcp/`): quote, history, pay, x402 fetch, ask for approval, freeze, and `create` for a wallet of your own | done, published as [`ulysses-wallet`](https://www.npmjs.com/package/ulysses-wallet) |
| Wallet registry in the services Worker (public data, verified on chain; the app re-verifies before opening a wallet) | done |
| x402 on Cardano: paying client and a Worker with three paid services ([docs/x402-cardano.md](docs/x402-cardano.md)) | done, Worker deployed |
| Request queue between agent and owner (Worker + KV) | done, same Worker |
| Layered answer to prompt injection, end to end on a devnet with no model in the loop | passing |
| Frontend with the agent: chat with payment and refusal cards, history and contract tabs, create-a-wallet wizard (`/crear`), settings page (`/ajustes`), light and dark themes, demo mode | live at <https://demo-ulysses-wallet.pages.dev> (access code); public site <https://ulysses-wallet.pages.dev> |
| Pitch with profitability (English and Spanish PDFs) | done |

### Numbers

| What | Count |
|---|---|
| Ulysses validators | 10 |
| Clauses of the factory menu | 12 (§1 to §12) |
| Attacks in the spec, each mapped to a test | 53 |
| Aiken tests of our own | 156 (552 checks counting the libraries) |
| Off-chain unit tests | 71 |
| Services Worker tests | 20 |
| Frontend tests | 110 |
| End-to-end tests on a devnet | 2 |

## Judging criteria and what we did for each

The hackathon scores five criteria, and only new work is judged. This is where to look for each one.

| Criterion | What Ulysses does | Where to check |
|---|---|---|
| **Technical execution** | Ten validators that compose with the contracts-library smart wallet through its withdraw-0 rule framework, shared helpers instead of copies, reference scripts to stay under the 16 KB transaction limit, typed off-chain builders usable from Node and the browser | [`on-chain/validators/`](on-chain/validators/), [`off-chain/src/ulysses/`](off-chain/src/ulysses/) |
| **Innovation** | No agent spending policy exists on Cardano. Ulysses puts the agent's budget, merchant list and approval threshold on chain, measures value flow instead of destinations (so the agent never needs permission for its own change), and adds factory limits that bound even a stolen owner key. The business model is on chain too: a protocol fee that owners cannot remove | [`spec/ulysses.md`](spec/ulysses.md) §4, [pitch](pitch/ulysses-pitch.pdf) |
| **Completion** | Deployed on preprod and used for real: payments, a refused attack and an approved big payment are on cardanoscan. A web app, a terminal CLI for every action, an MCP server on npm and a Worker with paid services, all live; `just build` and `just test` green, CI on every push | [Preprod deployment](#preprod-deployment), [`ROADMAP.md`](ROADMAP.md) |
| **Security** | A threat model that assumes the agent is compromised; every attack in the spec maps to a test that shows it fails (156 Aiken tests of our own, two of them property tests, and two end-to-end tests on a devnet: one runs every attack and checks which rule refused it, the other drives the MCP server with a scripted client through a prompt injection). We found and closed a flaw while building (swapping caps reset the period's budget), and an independent adversarial review found six more, all fixed with tests (A30 to A35) | [`spec/ulysses.md`](spec/ulysses.md) §7, [`SECURITY.md`](SECURITY.md) |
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

New in this hackathon: the ten Ulysses validators and their tests, the
`off-chain/src/ulysses/` builders, the MCP server, the x402 client and services,
the request queue, the end-to-end tests, the frontend and the agent.

The cardano-init gift card example was removed: Ulysses replaces it.

## Create your own wallet

Anyone with Lace on preprod and Node 22+ can have a Ulysses wallet of their
own, owned by their Lace, with one pasted command:

```bash
npx -y ulysses-wallet@0.5.2 create --owner <your Lace addr_test1...> --cap 20 --approval 10 --deposit 20 \
  --merchants "clima-api=addr_test1...,datos=addr_test1..."
```

The web app builds that command for you at `/crear` (connect Lace, pick the
rules, copy). The wizard also creates the agent key in your browser and passes
only its address with `--agent`, so when the wallet appears the chat in the
web app works right away, with nothing else to install. Without `--agent` the
command creates `~/.ulysses/agent.key`; then, in the web app, you either load
that file in the wallet page ("En esta página": the app checks it is the
wallet's agent key on chain and keeps it only in that browser) or follow the
"En Claude Desktop" steps to use it through the MCP server. The gear menu can
export the browser's agent key as `agent.key`. What the command does:

1. Creates a one-time payer key (`~/.ulysses/payer.key`, mode 600), prints its
   address and how much tADA it needs (about 445: 369 of it stays locked in the
   wallet's reference scripts), and waits until it arrives from the
   [preprod faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. Deploys the wallet (about 17 transactions, each printed as it is sent).
   Owners are the payer key and your Lace, one signature enough; the payer key
   is an owner only to sign the creation.
3. Writes the record to `~/.ulysses/wallets/<wallet>.json`, creates the agent
   key if missing and points `~/.ulysses/config.json` at the new wallet, so
   `npx ulysses-wallet` (the MCP server) pays from it.
4. Sends what is left to your Lace (5 tADA to the agent for fees) and deletes
   the payer key: from then on your Lace is the only owner anyone holds a key
   for.
5. Registers the record (public data) with the services Worker
   (`POST /registry`). In the web app, connecting that Lace lists your wallets;
   `/w/<wallet address>` opens one. The app never trusts the registry: it
   recomputes the wallet address from the record, and checks on chain that the
   wallet NFT is there and that the factory limits list your key as an owner.

Defaults: cap 20 tADA per day (menu 5, 10, 20, 40, 80), your signature above
10 tADA (5, 10, 20, 50 or `off`), 20 tADA starting budget, and the demo
merchants list when you give no `--merchants` (edit it later from the web
app). Tested end to end on preprod. Chain data comes from Koios, or set `DEMETER_API_KEY`,
`BLOCKFROST_PROJECT_ID` or `KOIOS_API_KEY`.

Known limit: the agent-key rotation authority of a created wallet is the
deleted payer key, so the agent key cannot be rotated; close the wallet (the
funds go to your Lace) and create a new one instead.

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
needs `AGENT_MNEMONIC`. The hosted copy at <https://demo-ulysses-wallet.pages.dev>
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
| Ulysses wallet (smart wallet) | [addr_test1wq6v0cxqte…6vlm3l](https://preprod.cardanoscan.io/address/addr_test1wq6v0cxqtez5evdf0rdatpm4wu0hv2mqx3kvwyhvs6fmeng6vlm3l) | `34c7e0c05e454cb1a978dbd58775771f762b60346cc712ec8693bccd` |
| Wallet config (Settings) | [addr_test1wrugatw47g…u5k65d](https://preprod.cardanoscan.io/address/addr_test1wrugatw47g96yq87qt0k4fywwfdzn0l970uzyrx3uankt6cu5k65d) | `f88eadd5f20ba200fe02df6aa48e725a29bfe5f3f8220cd1e76765eb` |
| Factory limits + reference scripts (`ulysses_limits`) | [addr_test1wppc59pr8z…zku6uw](https://preprod.cardanoscan.io/address/addr_test1wppc59pr8z6vx30tg0uf4zmtaswt4u8pc3nyx526ur68hyqzku6uw) | `438a142338b4c345eb43f89a8b6bec1cbaf0e1c46643515ae0f47b90` |
| `ulysses_admin` |  | `ca1813db17d831d092787fd9ff838fb728a3c85e484c18c17640b8ed` |
| `owner_deposit` (depositor rule) |  | `2b24328e03dc843523907caf7f8af1edbb8d5ea90c57f48880f9781f` |
| Active rule: Cap 20 tADA per hour |  | `8bf020650c7a84fa3546df84de1cfd4367e1fad03cc27e9f39e58b35` |
| Active rule: Merchants, slot 0 (clima-api, datos-api, gpu-api) |  | `ac8537a1ebad2bbe959e28741638d577492fc53486639338e8a243df` |
| Active rule: Approval above 10 tADA |  | `782875005bc3c8bf23061e19dbed9335777236e345b671f2184a6ccf` |
| Active rule: At most 20 tADA per payment |  | `8106f7d7fa7eb1c1e1d043b19675da2fd300281957bab6077f05c4a8` |
| Active rule: Per-merchant caps, slot 0 (clima-api 10 tADA, datos-api 10 tADA, gpu-api 20 tADA per hour) |  | `0ffe4045662b9e20ea17fe91fd9da87aced04b7fc846ec38d68efe9d` |
| Active rule: Protocol fee (0.3 %, min 1 tADA) |  | `4c3796447a9c6dd1929aebe882f812ee2d1660f28e58a1ef5d09d4a2` |
| Cap menu: 5 tADA per hour (library `lovelace_spending_period_limit`) |  | `e776e78ddb24cd56e961fa9425c958e5fa9c0f9f93e78498e149cd53` |
| Cap menu: 10 tADA per hour (library `lovelace_spending_period_limit`) |  | `ba710f953e1ae3c54d9fd565ce202a5d6360d35d2fae350da9665b76` |
| Cap menu: 20 tADA per hour (library `lovelace_spending_period_limit`) |  | `8bf020650c7a84fa3546df84de1cfd4367e1fad03cc27e9f39e58b35` |
| Cap menu: 40 tADA per hour (library `lovelace_spending_period_limit`) |  | `bcdcdc5f544a919a77f7ebb1a668aa903e7a802d7083e23c64ddfb8b` |
| Cap menu: 80 tADA per hour (library `lovelace_spending_period_limit`) |  | `aa5790278832bd5bdd72f15c1fbbe7241d3df4069205d3a7939e9899` |
| Rule menu: merchant slot 0 (the agent may add it empty, to freeze) |  | `ac8537a1ebad2bbe959e28741638d577492fc53486639338e8a243df` |
| Rule menu: merchant slot 1 (the agent may add it empty, to freeze) |  | `5f0260edfe0f7e242cc2437073bd6036b91f831fd6e59f21e5c46855` |
| Rule menu: merchant slot 2 (the agent may add it empty, to freeze) |  | `22a76d73ec582846a3dc63e7f912decbb864861950d81db3e2d39400` |
| Rule menu: approval above 5 tADA |  | `15dd513d8e91760d0464e0cf2c0fb0bd9b5271775a5cfedfc237d3f6` |
| Rule menu: approval above 10 tADA |  | `782875005bc3c8bf23061e19dbed9335777236e345b671f2184a6ccf` |
| Rule menu: approval above 20 tADA |  | `84da345f7465526d47d52f4c5da98aa499128841970df76687ae881a` |
| Rule menu: approval above 50 tADA |  | `3469ff2604f6f65c5a6a3461a7c72379b741b4956c9a8e094b5887bc` |
| Rule menu: at most 2 tADA per payment (library `lovelace_spending_limit`) |  | `d0a093e25285de0c8a199b7afc8afd312d68cf7756df1e3f291b900d` |
| Rule menu: at most 5 tADA per payment (library `lovelace_spending_limit`) |  | `959f79924d3311de5ea3e934ac0c326407e47dca384ddcd9208bda73` |
| Rule menu: at most 10 tADA per payment (library `lovelace_spending_limit`) |  | `9a8789834eeb201372999462cf589f3b0d0f8c2e4f05e8e873ee161f` |
| Rule menu: at most 20 tADA per payment (library `lovelace_spending_limit`) |  | `8106f7d7fa7eb1c1e1d043b19675da2fd300281957bab6077f05c4a8` |
| Rule menu: per-merchant caps, slot 0 (`merchant_cap`) |  | `0ffe4045662b9e20ea17fe91fd9da87aced04b7fc846ec38d68efe9d` |
| Rule menu: per-merchant caps, slot 1 (`merchant_cap`) |  | `9e680de66d19ac3fe260526957b0efdae6007500cf72928b611f5133` |
| Rule menu: pays only 12:00 to 21:00 UTC (`payment_hours`) |  | `dad7479908aff88728fb2bc539ffb46d2b32105130ec148cb77eac54` |
| Rule menu: pays only 11:00 to 23:00 UTC (`payment_hours`) |  | `99263461fb25db561716e0ae4e850595edb11fd364569d38135fd1d7` |
| Rule menu: pays only 11:00 to 1:00 UTC (`payment_hours`) |  | `dd1c7dc92824686865361ff227aec214e1ebd0e2f24c21e2fba48686` |
| Rule menu: at most 5 payments per hour (`payment_count`) |  | `640de0d1cf59c6a56d8f8a6dd21b27d7851bf5753fac71158ec82b69` |
| Rule menu: at most 10 payments per hour (`payment_count`) |  | `3155bbf0694cb59bdad59ec546ae346ba87d57abe897cf969a0e293b` |
| Rule menu: at most 30 payments per hour (`payment_count`) |  | `0db9c399a3030f13ff48438223e3ecee273252d8139d2cdcfea9ca86` |
| Rule menu: agent key expiry, slot 0 (`agent_expiry`) |  | `7906cbd036cc44c6fdb94d7a88123fde0dcbd20f5c21a972e25b9b57` |
| Rule menu: agent key expiry, slot 1 (`agent_expiry`) |  | `2cf622e377d894e8bd38860604da95b78f12f6cd8de3911408ad9827` |
<!-- addresses:end -->

The demo wallet has two owners (1 of 2), a cap of 20 tADA per hour, three merchants, approval above 10 tADA, the protocol fee and owner-only deposits. Recovery address: [addr_test1qzt8my4jz5…mckl24](https://preprod.cardanoscan.io/address/addr_test1qzt8my4jz5c4ln0k02fka0gjefn6ugr3kfepsdtq62nwgmwtn8z5cy56x5kq2apdd5vvlqczcg9g7a4l4xt57s96lv0smckl24).

Live, all on preprod:

- **Web app:** <https://demo-ulysses-wallet.pages.dev>, behind an access code (the public site with the landing is <https://ulysses-wallet.pages.dev>). The demo build carries the demo agent key so
  the in-browser agent can pay with no setup, and that key is not for everybody: the site shows one field and asks for the
  code. Judges get the code with the submission; to run it yourself
  with no code, `just frontend`.
- **Paid services (x402) and request queue:** <https://ulysses-services.decoudjuanmanuel1.workers.dev>
- **MCP server:** `npx -y ulysses-wallet@0.5.2` ([npm](https://www.npmjs.com/package/ulysses-wallet))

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
npx ulysses-wallet@0.5.2 init     # creates the agent key (a file, mode 600) and prints its address
```

```json
{ "mcpServers": { "ulysses": { "command": "npx", "args": ["-y", "ulysses-wallet@0.5.2"] } } }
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

Payments chain: the wallet holds its funds in one UTxO, so each payment is
built on the outputs of the previous one without waiting for a block (three
payments in 16.5 s on preprod).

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
