# Leash

**On-chain spending rules for AI agents on Cardano.** A business gives its AI
agents a budget; the Cardano ledger, not the prompt, decides what they can do
with it.

In May 2026 a post on X with a message hidden in Morse code made an AI agent
give away around USD 150,000. There was no bug: the agent obeyed. Today a
business that lets an agent pay has two bad options: hand over the whole key,
or approve every payment by hand.

With Leash, the agent holds a key to a contracts-library smart wallet whose
rules run on chain:

- **Budget per period**: a cap the agent cannot exceed (library rule).
- **Merchants only**: everything that leaves the wallet reaches an allowed
  merchant; the agent can never pay itself.
- **Freeze** in one transaction, **big payments** that wait for the owner.
- **Factory limits** that not even the owner can change: a ceiling for the cap
  and a recovery address that receives everything on close. A stolen owner key
  cannot empty the wallet either.
- **Protocol fee** on every payment (how Leash earns), set in a Settings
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
| Validators (`merchant_only`, `leash_admin`, `leash_limits`, `protocol_fee`, `big_payment_approval`, `owner_deposit`) | done, unit and property tests |
| Off-chain builders (create, pay, change rules, freeze, close, deposit) | done |
| End-to-end test on a Yaci devnet (every attack in the spec) | passing |
| Deploy on preprod | done (below) |
| Big payment approval, agent key rotation, refusal reasons | done |
| Frontend with the agent | in progress |

## Judging criteria and what we did for each

The hackathon scores five criteria, and only new work is judged. This is where to look for each one.

| Criterion | What Leash does | Where to check |
|---|---|---|
| **Technical execution** | Six validators that compose with the contracts-library smart wallet through its withdraw-0 rule framework, shared helpers instead of copies, reference scripts to stay under the 16 KB transaction limit, typed off-chain builders usable from Node and the browser | [`on-chain/validators/`](on-chain/validators/), [`off-chain/src/leash/`](off-chain/src/leash/) |
| **Innovation** | No agent spending policy exists on Cardano. Leash puts the agent's budget, merchant list and approval threshold on chain, measures value flow instead of destinations (so the agent never needs permission for its own change), and adds factory limits that bound even a stolen owner key. The business model is on chain too: a protocol fee that owners cannot remove | [`spec/leash.md`](spec/leash.md) §4, [pitch](pitch/leash-pitch.pdf) |
| **Completion** | Deployed on preprod and used for real: payments, a refused attack and an approved big payment are on cardanoscan. Terminal CLI for every action (the web app is in progress), `just build` and `just test` green, CI on every push | [Preprod deployment](#preprod-deployment), [`ROADMAP.md`](ROADMAP.md) |
| **Security** | A threat model that assumes the agent is compromised; every attack in the spec maps to a test that shows it fails (52 Aiken tests, a property test, an end-to-end test on a devnet that also checks which rule refused each attack). We found and closed a flaw while building (swapping caps reset the period's budget), and an independent adversarial review found six more, all fixed with tests (A30 to A35) | [`spec/leash.md`](spec/leash.md) §7, [`SECURITY.md`](SECURITY.md) |
| **Tools** | Generated with cardano-init v0.6.1 (`--contracts-library`, Aiken, MeshJS, Yaci devnet) and its first commit; the contracts-library smart wallet, two Settings instances (wallet config and protocol fee), its `lovelace_spending_period_limit` rule and its `no_hidden_outflows` guard are used as published, through `@contracts-library/meshjs` | [What we reuse](#what-we-reuse-not-judged-and-what-is-new), the first commit of this repository |

## How it works

Pitch: [`pitch/leash-pitch.pdf`](pitch/leash-pitch.pdf) (who pays, how it earns, why now).
Roadmap and open work: [`ROADMAP.md`](ROADMAP.md).

Read the full protocol in [`spec/leash.md`](spec/leash.md): actors,
validators, transactions, invariants, and an attack-by-attack table that
points to the test proving each attack fails.

| What | Where |
|---|---|
| Leash validators | [`on-chain/validators/`](on-chain/validators/) (`merchant_only.ak`, `leash_admin.ak`, `leash_limits.ak`, `protocol_fee.ak`, `big_payment_approval.ak`, `owner_deposit.ak`) |
| Shared helpers and test fixtures | [`on-chain/lib/leash/`](on-chain/lib/leash/) |
| Transaction builders | [`off-chain/src/leash/`](off-chain/src/leash/) |
| Terminal CLI | [`off-chain/src/cli.ts`](off-chain/src/cli.ts) |
| MCP server for any agent | [`off-chain/src/mcp.ts`](off-chain/src/mcp.ts) |
| Security model | [`SECURITY.md`](SECURITY.md) |
| Cost per number of clauses | [`docs/costs.md`](docs/costs.md) |
| End-to-end test | [`off-chain/src/leash/leash.integration.test.ts`](off-chain/src/leash/leash.integration.test.ts) |

### What we reuse (not judged) and what is new

| Reused, as is | License |
|---|---|
| contracts-library smart wallet, Settings and `lovelace_spending_period_limit` (Aiken `v0.1.0`, `@contracts-library/meshjs` `0.2.0`) | Apache-2.0 |
| `no_hidden_outflows` guard and the withdraw-0 helpers of the library | Apache-2.0 |
| cardano-init scaffold (Justfiles, devnet harness) | Apache-2.0 |
| MeshJS `@meshsdk/core` 2.0.1 | Apache-2.0 |
| Aiken stdlib v4 and `aiken-lang/fuzz` v3 | Apache-2.0 |

New in this hackathon: the six Leash validators and their tests, the
`off-chain/src/leash/` builders, the end-to-end test, the frontend and the
agent.

The cardano-init gift card example was removed: Leash replaces it.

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
| Leash wallet (smart wallet) | [addr_test1wpped3aqur…qck99a](https://preprod.cardanoscan.io/address/addr_test1wpped3aqurzq0aqlymegqxjjrd7vk9a2g3et90k2u5wg73cqck99a) | `4396c7a0e0c407f41f26f2801a521b7ccb17aa4472b2becae51c8f47` |
| Wallet config (Settings) | [addr_test1wq7ald8zky…mrp2pa](https://preprod.cardanoscan.io/address/addr_test1wq7ald8zkylz0zs4n539w6w92vrk8r5rc7ujexkkejvzr4qmrp2pa) | `3ddfb4e2b13e278a159d225769c55307638e83c7b92c9ad6cc9821d4` |
| Factory limits + reference scripts (`leash_limits`) | [addr_test1wrewll9xs9…qmstpa](https://preprod.cardanoscan.io/address/addr_test1wrewll9xs9xglgwzaa26f6s84fx350jqg2vs4wlr9xuf20gqmstpa) | `f2effca6814c8fa1c2ef55a4ea07aa4d1a3e4042990abbe329b8953d` |
| `leash_admin` |  | `e224712b2d45c8d72123455323ca786943d11452b2086db1591655a2` |
| Cap 5 tADA per hour (library `lovelace_spending_period_limit`) |  | `b0953bf21b9556ac9c278a1c711885255feecceda637a8dd419e3aa2` |
| Cap 10 tADA per hour (library `lovelace_spending_period_limit`) |  | `cf897580b9f6c5975475c3d2b80d35d8749861c5df44a6c68257de1b` |
| Cap 20 tADA per hour (library `lovelace_spending_period_limit`) |  | `7c5e67aac86110567ce77602aee2646a96cbb4e52806ff3d47e3463a` |
| Cap 40 tADA per hour (library `lovelace_spending_period_limit`) |  | `457dca3990084b50b1c18050b2077e0cb77439d55d99f874b3d8cf4e` |
| Cap 80 tADA per hour (library `lovelace_spending_period_limit`) |  | `5a1b32914bf3357bfdc0c64f336f4924181c30a34fac8211c8caffb1` |
| Rule: merchants (clima-api, datos-api, gpu-api) |  | `58f20e066df1547318ed4d6340b6e309eb65a902a094daa0edcdf50f` |
| Rule: bigPayment (above 10 tADA) |  | `9201eb91bf085e9d22bb128007a65ef9ab4e4aaafd43031c499bc4d1` |
| Rule: fee (0.3 %, min 1 tADA) |  | `5e8c2c6771bc278682839cdfd6bb0386b47870c916cefee04b044402` |

The demo wallet has two owners (1 of 2), a cap of 20 tADA per hour, three merchants, approval above 10 tADA and the protocol fee. Recovery address: [addr_test1qzt8my4jz5…mckl24](https://preprod.cardanoscan.io/address/addr_test1qzt8my4jz5c4ln0k02fka0gjefn6ugr3kfepsdtq62nwgmwtn8z5cy56x5kq2apdd5vvlqczcg9g7a4l4xt57s96lv0smckl24).

First payment on preprod: [7a53c9de…](https://preprod.cardanoscan.io/transaction/7a53c9dee38ddd9b8102870a9c65cf2b3c42772c8d9fdc753e84b85b289dc1a3) (1 tADA to clima-api plus the 1 tADA protocol fee). Approved big payment: [3e7f50bf…](https://preprod.cardanoscan.io/transaction/3e7f50bf7c9628c57cc4dc35f69cd0601e2e810828e21ffd77e57d8e0500f350) (15 tADA to gpu-api, signed by the agent and an owner).

### From the terminal

```bash
just -f off-chain/Justfile status
just -f off-chain/Justfile pay clima-api 1      # agent key (AGENT_MNEMONIC in off-chain/.env.local)
just -f off-chain/Justfile freeze               # owner key (OWNER_MNEMONIC)
just -f off-chain/Justfile cap 10

# Big payments (over 10 tADA in the demo): the agent asks, an owner approves
just -f off-chain/Justfile request gpu-api 15   # agent signs, payment waits
just -f off-chain/Justfile pending
just -f off-chain/Justfile approve <id>         # owner co-signs and submits

# Rules recovered from the chain alone, and agent key rotation (library code)
just -f off-chain/Justfile rules
```

### From your own agent (MCP)

`off-chain/src/mcp.ts` is an MCP server with four tools: `leash_status`,
`leash_rules`, `leash_pay` and `leash_request_approval`. Any MCP client
(Claude Desktop, Cursor, your own agent) pays from the Leash wallet with its
own model; the chain refuses whatever is outside the rules. It needs only the
agent key (`AGENT_MNEMONIC` in `off-chain/.env.local`); owner actions are not
exposed.

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "leash": { "command": "npx", "args": ["tsx", "/path/to/leash/off-chain/src/mcp.ts"] }
  }
}
```

On Windows with the repository in WSL, use
`"command": "wsl", "args": ["-d", "Ubuntu", "--", "bash", "-lc", "cd ~/leash/off-chain && npx tsx src/mcp.ts"]`.
Check it without a client: `just -f off-chain/Justfile mcp-smoke` (pays clima-api
1 tADA and shows an unlisted address being refused).

## License

Apache-2.0.
