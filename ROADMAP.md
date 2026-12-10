# Roadmap

Work is tracked in [issues](https://github.com/DecoudJuan/ulysses/issues) grouped by
[milestones](https://github.com/DecoudJuan/ulysses/milestones). Juan owns the
protocol, tooling and delivery; Julián owns the frontend and the agent.

## Done (Thursday 10/12)

- Five Ulysses validators with unit and property tests: `merchant_only`,
  `ulysses_admin`, `ulysses_limits`, `protocol_fee`, `big_payment_approval`.
- A flaw found and closed: swapping caps reset the period's budget.
- Off-chain builders: create, pay, change rules, freeze, close, deposit, with
  reference scripts.
- End-to-end test on a Yaci devnet covering every ledger-level attack in the
  spec, in CI.
- Protocol fee on chain (0.3 %, minimum 1 ADA) set in a contracts-library
  Settings instance.
- Preprod deployment, terminal CLI (status, pay, freeze, cap, close) and big
  payment approval (request, approve, reject), tried on preprod.
- Specification, security notes and pitch PDF.
- MCP server (status, rules, pay, request approval), tried on preprod.
- Independent adversarial review: six findings fixed with tests (A30 to A35).

## Friday 11/12: core demo

The agent pays from the web app and every refusal is visible.

| Issue | Owner |
|---|---|
| [#1](https://github.com/DecoudJuan/ulysses/issues/1) Frontend scaffold with `just frontend` | Julián |
| [#2](https://github.com/DecoudJuan/ulysses/issues/2) "Try the demo": read the preprod wallet | Julián |
| [#3](https://github.com/DecoudJuan/ulysses/issues/3) Agent chat with tools | Julián |
| [#4](https://github.com/DecoudJuan/ulysses/issues/4) Simulated services and the prompt injection | Julián |
| [#5](https://github.com/DecoudJuan/ulysses/issues/5) History table and the refusal moment | Julián |
| [#13](https://github.com/DecoudJuan/ulysses/issues/13) Lace signs owner transactions | Juan |
| [#14](https://github.com/DecoudJuan/ulysses/issues/14) Name the refused clause (done) | Juan |
| [#15](https://github.com/DecoudJuan/ulysses/issues/15) Recover the active rules from the chain (done) | Juan |
| [#29](https://github.com/DecoudJuan/ulysses/issues/29) MCP server as an npm package (built and tested, runs from the repository; not on npm yet) | Juan |
| [#30](https://github.com/DecoudJuan/ulysses/issues/30) MCP tools: quote, history, freeze (done) | Juan |
| [#31](https://github.com/DecoudJuan/ulysses/issues/31) x402 for Cardano: client and demo services (done, Worker deployed) | Juan |
| [#32](https://github.com/DecoudJuan/ulysses/issues/32) Request queue for approvals (done, Worker deployed) | Juan |

## Saturday 12/12: polish

| Issue | Owner |
|---|---|
| [#6](https://github.com/DecoudJuan/ulysses/issues/6) Freeze and unfreeze with Lace | Julián |
| [#7](https://github.com/DecoudJuan/ulysses/issues/7) Contract settings modal | Julián |
| [#8](https://github.com/DecoudJuan/ulysses/issues/8) Big payment approval in the UI | Julián |
| [#9](https://github.com/DecoudJuan/ulysses/issues/9) Attacker mode | Julián |
| [#10](https://github.com/DecoudJuan/ulysses/issues/10) Validation test suite | Julián |
| [#11](https://github.com/DecoudJuan/ulysses/issues/11) Deploy to Cloudflare Pages | Julián |
| [#16](https://github.com/DecoudJuan/ulysses/issues/16) Rotate or revoke the agent key (done) | Juan |
| [#17](https://github.com/DecoudJuan/ulysses/issues/17) Execution cost and maximum clauses (done) | Juan |
| [#33](https://github.com/DecoudJuan/ulysses/issues/33) Layered response to prompt injection (done) | Juan |
| [#34](https://github.com/DecoudJuan/ulysses/issues/34) Approval page that decodes the transaction | Julián |
| [#28](https://github.com/DecoudJuan/ulysses/issues/28) Multi-agent scene (optional) | Julián |
| [#18](https://github.com/DecoudJuan/ulysses/issues/18) Pitch review with app screenshots | Juan |

## Sunday 13/12: submission (18:00 UTC)

| Issue | Owner |
|---|---|
| [#12](https://github.com/DecoudJuan/ulysses/issues/12) UI review | Julián |
| [#19](https://github.com/DecoudJuan/ulysses/issues/19) Rehearse the demo, record the backup video | Juan |
| [#20](https://github.com/DecoudJuan/ulysses/issues/20) Final submission | Juan |

## Business phase (14-15/12)

- [#21](https://github.com/DecoudJuan/ulysses/issues/21) Shortlist presentation.

## After the hackathon: towards mainnet

1. [#22](https://github.com/DecoudJuan/ulysses/issues/22) External audit of the six validators.
2. [#23](https://github.com/DecoudJuan/ulysses/issues/23) Mainnet deployment with a multisig treasury.
3. [#24](https://github.com/DecoudJuan/ulysses/issues/24) CLI as `npx ulysses` (the MCP server ships first, #29).
4. [#25](https://github.com/DecoudJuan/ulysses/issues/25) Stablecoin budgets.
5. [#26](https://github.com/DecoudJuan/ulysses/issues/26) Per-merchant caps and agent key expiry.
6. [#27](https://github.com/DecoudJuan/ulysses/issues/27) Integrations with wallets and agent platforms.
