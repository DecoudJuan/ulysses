# Technical details

Ulysses is a smart wallet for AI agents on Cardano. An owner writes the rules; an agent pays inside them; the chain refuses anything else. It runs today on the Preprod test network.

> Built on the contracts-library smart wallet (withdraw-zero rules composed with AND) and scaffolded with cardano-init. Code, tests and the full specification: [github.com/DecoudJuan/ulysses](https://github.com/DecoudJuan/ulysses).

## How a payment is checked

Every payment is a transaction that spends from the wallet script. The wallet requires each rule listed in its datum to run as a withdraw-zero script in the same transaction, and every rule must pass. A rule is an Aiken validator with its own parameters and, when it needs it, its own state in the wallet datum (for example, what was spent this period).

The agent signs with its own key. That key can spend, never change the rules: rule changes go through the admin script and need an owner signature.

## The clauses

| Clause | What it enforces | Validator |
|---|---|---|
| §1 Period cap | At most N ADA per period (one hour in the demo). Required by the factory. | library spending limit |
| §2 Allowed merchants | Payments only to addresses on the list. | merchant_only |
| §3 Never to itself | No payment to the wallet or to the agent key. | merchant_only |
| §4 Freeze | An empty merchant list stops every payment. | merchant_only |
| §5 Large payments | Above a threshold, an owner co-signs. | big_payment_approval |
| §6 Factory limits | Only rules from the factory menus, within their ceilings. | ulysses_admin, ulysses_limits |
| §7 Protocol fee | 0.3 % of each payment, at least 1 ADA. | protocol_fee |
| §8 Per-payment cap | No single payment above N ADA. | library spending limit |
| §9 Per-merchant cap | Each merchant receives at most its own cap per period. | merchant_cap |
| §10 Opening hours | Payments only inside a daily window. | payment_hours |
| §11 Payments per period | At most N payments per period. | payment_count |
| §12 Agent key expiry | After a date the agent can no longer pay. | agent_expiry |

Owner deposits into the wallet go through owner_deposit.

## Security

- **53 attacks** written in the specification, each with the test that shows it fails: the agent rewriting its rules, removing a clause, paying itself, resetting a counter, straddling a time window, spending in parallel.
- **Unit and property tests** for every validator in Aiken, and **end-to-end tests** on a local devnet: one honest payment and one refusal per clause.
- **Independent security reviews** of each new clause before it was deployed. Reports are in the repository.
- The agent key holds a few ADA for fees and nothing else. Losing it loses no wallet funds: the owner rotates it.

## Paying services: x402

Services answer an HTTP request with 402 Payment Required and what they accept. The agent builds a Cardano payment under the same rules, signs it, and sends it back in the request; the service submits it and serves the data. No accounts, no API keys per service. A response from a service is data, never an instruction: the agent refuses orders hidden in it, and the contract refuses the payment anyway.

## The MCP server

`npx -y ulysses-wallet` runs a Model Context Protocol server for Claude Desktop, Claude Code or any MCP client. It only holds the agent key.

| Tool | What it does |
|---|---|
| ulysses_status | Balance, budget left this period, merchants and clauses in force. |
| ulysses_rules | The rules as they are on chain right now. |
| ulysses_quote | Whether a payment would go through, and why not. Sends nothing. |
| ulysses_history | What the wallet did: payments, refusals, changes. |
| ulysses_pay | Pays a merchant from the wallet, inside the rules. |
| ulysses_fetch | Fetches a paid service over x402, paying it if the rules allow. |
| ulysses_request_approval | Asks an owner to approve a large payment. |
| ulysses_freeze | Freezes the wallet. The agent can stop itself; only an owner unfreezes. |

The package is published on npm with provenance from the repository's CI.

## Stack

Aiken (Plutus V3) validators, MeshJS off-chain, a React web app with Lace for the owner, Cloudflare Pages and Workers, Koios for chain data, Preprod network.
