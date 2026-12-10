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
| Validators (`merchant_only`, `leash_admin`, `leash_limits`, `protocol_fee`, `big_payment_approval`) | done, unit and property tests |
| Off-chain builders (create, pay, change rules, freeze, close, deposit) | done |
| End-to-end test on a Yaci devnet (every attack in the spec) | passing |
| Deploy on preprod | in progress |
| Frontend with the agent | in progress |

## How it works

Read the full protocol in [`spec/leash.md`](spec/leash.md): actors,
validators, transactions, invariants, and an attack-by-attack table that
points to the test proving each attack fails.

| What | Where |
|---|---|
| Leash validators | [`on-chain/validators/`](on-chain/validators/) (`merchant_only.ak`, `leash_admin.ak`, `leash_limits.ak`, `protocol_fee.ak`, `big_payment_approval.ak`) |
| Shared helpers and test fixtures | [`on-chain/lib/leash/`](on-chain/lib/leash/) |
| Transaction builders | [`off-chain/src/leash/`](off-chain/src/leash/) |
| End-to-end test | [`off-chain/src/leash/leash.integration.test.ts`](off-chain/src/leash/leash.integration.test.ts) |

### What we reuse (not judged) and what is new

| Reused, as is | License |
|---|---|
| contracts-library smart wallet, Settings and `lovelace_spending_period_limit` (Aiken `v0.1.0`, `@contracts-library/meshjs` `0.2.0`) | Apache-2.0 |
| `no_hidden_outflows` guard and the withdraw-0 helpers of the library | Apache-2.0 |
| cardano-init scaffold (Justfiles, devnet harness, gift card example) | Apache-2.0 |
| MeshJS `@meshsdk/core` 2.0.1 | Apache-2.0 |
| Aiken stdlib v4 and `aiken-lang/fuzz` v3 | Apache-2.0 |

New in this hackathon: the five Leash validators and their tests, the
`off-chain/src/leash/` builders, the end-to-end test, the frontend and the
agent.

The cardano-init gift card example (`giftcard.ak`, `contract.ts`, `cli.ts`)
is still in the tree as the scaffold left it.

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
Public networks read chain data from Koios (no key needed) or from Demeter
when `DEMETER_API_KEY` is set (see `off-chain/.env.example`).

## Preprod deployment

Script addresses and policy ids go here after the preprod deploy.

## License

Apache-2.0.
