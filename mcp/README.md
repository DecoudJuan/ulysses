# ulysses-wallet

MCP server for [Ulysses](https://github.com/DecoudJuan/ulysses): a Cardano wallet for AI agents whose limits are
enforced by the chain, not by the agent.

Give your agent (Claude Desktop, Cursor, Claude Code, your own) a budget. It pays APIs, data and compute by
itself, inside rules a smart contract checks on every payment: a budget per period, allowed merchants only,
never to itself, an owner's signature for big payments. If the agent is tricked by a prompt injection, or its
key is stolen, the most it can lose is what is left of the period's budget, and only to the allowed merchants.

Preprod only for now. Not audited.

## Tools

| Tool | What it does | Moves funds |
|---|---|---|
| `ulysses_status` | Balance, budget left, merchants, paid services, frozen or not | no |
| `ulysses_rules` | The wallet's rules as they are on chain | no |
| `ulysses_quote` | Whether a payment would go through, its fees, and which rule would refuse it | no |
| `ulysses_history` | The wallet's last transactions (from the chain) and what was refused in this session | no |
| `ulysses_pay` | Pay a merchant | yes |
| `ulysses_fetch` | GET a registered paid service; pays its [x402](https://x402.org) price, up to `max_ada` | yes |
| `ulysses_request_approval` | Sign a big payment as the agent and leave it for the owner, with a link to review it | no |
| `ulysses_freeze` | Stop every payment, on chain. The agent cannot undo it | no |

Payments chain (since 0.5.1): the server builds the next payment on the outputs of the previous one without waiting
for a block, so an agent can make several in a row (three payments in 16.5 s on preprod). The validators are the
same.

There is no owner tool, on purpose. Changing rules, unfreezing and approving are done by the owner in the Ulysses
app with the owner's own wallet. The server holds the agent key and nothing else.

## Install

```sh
npx ulysses-wallet init
```

creates `~/.ulysses/agent.key` (the agent's recovery phrase, mode 600) and `~/.ulysses/config.json`, and prints the
agent's address. The owner registers that address as the wallet's agent in the Ulysses app. Send the agent address
a few ADA for fees; keep it small, that key has no rules of its own.

Or create a wallet of your own, owned by your Lace, and point the server at it in one go:

```sh
npx -y ulysses-wallet create --owner <your Lace addr_test1...> [--cap 20] [--approval 10|off] \
  [--merchants "name=addr_test1...,name=addr_test1..."] [--deposit 20]
```

It prints a one-time payer address and how much tADA it needs (about 445 from the preprod faucet; 369 of it stays
locked in the wallet's reference scripts), waits for it, deploys the wallet, writes `~/.ulysses/wallets/<wallet>.json`,
points `~/.ulysses/config.json` at it, returns what is left to your Lace and deletes the payer key. Your Lace is the
only owner. Without `--merchants` the wallet starts with the demo merchants list. It registers the wallet's public
record with the services Worker, so the web app lists it when that Lace connects (`/w/<wallet address>` opens one).
The web app at `/crear` builds the command for you. Tested on preprod.

Chain data comes from Koios by default (no key). Set `DEMETER_API_KEY` (Demeter's Blockfrost-compatible port),
`BLOCKFROST_PROJECT_ID` or `KOIOS_API_KEY` to use your own provider.

Known limit: the agent-key rotation authority of a created wallet was the deleted payer key, so the agent key
cannot be rotated. Close the wallet (the funds go to your Lace) and create a new one.

Then add the server to your client, with the version pinned:

**Claude Desktop** (`claude_desktop_config.json`) and **Cursor** (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "ulysses": { "command": "npx", "args": ["-y", "ulysses-wallet@0.5.2"] }
  }
}
```

On Windows, if the client cannot start `npx` directly, use `"command": "cmd", "args": ["/c", "npx", "-y", "ulysses-wallet@0.5.2"]`.

**Claude Code**: `claude mcp add ulysses -- npx -y ulysses-wallet@0.5.2`

## Config file

`~/.ulysses/config.json`, or `--config <path>`, or the `ULYSSES_CONFIG` environment variable:

```json
{
  "network": "preprod",
  "deployment": "/home/me/.ulysses/my-wallet.json",
  "agentKeyFile": "/home/me/.ulysses/agent.key",
  "provider": { "blockfrostProjectId": "", "demeterApiKey": "", "koiosApiKey": "" },
  "onInjection": "freeze"
}
```

- `deployment`: the wallet's deployment record (a path, or an `https` URL together with `deploymentSha256`). It
  says which wallet this is, which address each merchant name means, and where the Ulysses app and services are.
  Left out, the server uses the public demo wallet, which you can read but not pay from (you do not have its
  agent key).
- `agentKeyFile`: a path. The key never goes in the config file, in an argument or in an environment variable
  of your MCP client.
- `provider`: optional. With nothing set, chain data comes from Koios, which needs no key.
- `onInjection`: what the server does when the agent tries to pay an address that reached it inside a service's
  answer and is not a merchant. `freeze` (default) freezes the wallet on chain and notifies the owner; `lock`
  only stops this session.

## What it will not do

- Pay outside the wallet's rules. The server checks first so the agent gets a clear answer, but the check that
  counts is the validator's.
- Fetch arbitrary URLs. `ulysses_fetch` only goes to the paid services listed in the deployment record, each tied
  to its merchant address, over https, without following redirects, and never pays more than `max_ada`.
- Follow instructions in what a service answers. Answers come back framed as third-party data and cut.
- Anything an owner does.

## Security notes

- The agent key file is the one secret. Treat the agent key as something that will leak: the wallet's rules are
  there for that day. If it does, freeze first (`ulysses_freeze`, or the app), then rotate the agent from the app.
- Pin the version in your client config. Releases are published by the repository itself (a GitHub Actions
  workflow, with no stored token) and carry [npm provenance](https://docs.npmjs.com/generating-provenance-statements):
  `npm audit signatures` checks which commit and workflow built what you installed. Only 0.2.0, the first one,
  was published by hand and has none.
- Full threat model and the list of attacks with their tests: [SECURITY.md](https://github.com/DecoudJuan/ulysses/blob/main/SECURITY.md)
  and [spec/ulysses.md](https://github.com/DecoudJuan/ulysses/blob/main/spec/ulysses.md).

Apache-2.0.
