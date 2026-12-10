# leash-wallet

MCP server for [Leash](https://github.com/DecoudJuan/leash): a Cardano wallet for AI agents whose limits are
enforced by the chain, not by the agent.

Give your agent (Claude Desktop, Cursor, Claude Code, your own) a budget. It pays APIs, data and compute by
itself, inside rules a smart contract checks on every payment: a budget per period, allowed merchants only,
never to itself, an owner's signature for big payments. If the agent is tricked by a prompt injection, or its
key is stolen, the most it can lose is what is left of the period's budget, and only to the allowed merchants.

Preprod only for now. Not audited.

## Tools

| Tool | What it does | Moves funds |
|---|---|---|
| `leash_status` | Balance, budget left, merchants, paid services, frozen or not | no |
| `leash_rules` | The wallet's rules as they are on chain | no |
| `leash_quote` | Whether a payment would go through, its fees, and which rule would refuse it | no |
| `leash_history` | The wallet's last transactions (from the chain) and what was refused in this session | no |
| `leash_pay` | Pay a merchant | yes |
| `leash_fetch` | GET a registered paid service; pays its [x402](https://x402.org) price, up to `max_ada` | yes |
| `leash_request_approval` | Sign a big payment as the agent and leave it for the owner, with a link to review it | no |
| `leash_freeze` | Stop every payment, on chain. The agent cannot undo it | no |

There is no owner tool, on purpose. Changing rules, unfreezing and approving are done by the owner in the Leash
app with the owner's own wallet. The server holds the agent key and nothing else.

## Install

```sh
npx leash-wallet init
```

creates `~/.leash/agent.key` (the agent's recovery phrase, mode 600) and `~/.leash/config.json`, and prints the
agent's address. The owner registers that address as the wallet's agent in the Leash app. Send the agent address
a few ADA for fees; keep it small, that key has no rules of its own.

Then add the server to your client, with the version pinned:

**Claude Desktop** (`claude_desktop_config.json`) and **Cursor** (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "leash": { "command": "npx", "args": ["-y", "leash-wallet@0.2.0"] }
  }
}
```

On Windows, if the client cannot start `npx` directly, use `"command": "cmd", "args": ["/c", "npx", "-y", "leash-wallet@0.2.0"]`.

**Claude Code**: `claude mcp add leash -- npx -y leash-wallet@0.2.0`

## Config file

`~/.leash/config.json`, or `--config <path>`, or the `LEASH_CONFIG` environment variable:

```json
{
  "network": "preprod",
  "deployment": "/home/me/.leash/my-wallet.json",
  "agentKeyFile": "/home/me/.leash/agent.key",
  "provider": { "blockfrostProjectId": "", "demeterApiKey": "", "koiosApiKey": "" },
  "onInjection": "freeze"
}
```

- `deployment`: the wallet's deployment record (a path, or an `https` URL together with `deploymentSha256`). It
  says which wallet this is, which address each merchant name means, and where the Leash app and services are.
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
- Fetch arbitrary URLs. `leash_fetch` only goes to the paid services listed in the deployment record, each tied
  to its merchant address, over https, without following redirects, and never pays more than `max_ada`.
- Follow instructions in what a service answers. Answers come back framed as third-party data and cut.
- Anything an owner does.

## Security notes

- The agent key file is the one secret. Treat the agent key as something that will leak: the wallet's rules are
  there for that day. If it does, freeze first (`leash_freeze`, or the app), then rotate the agent from the app.
- Pin the version in your client config. The package is published with
  [npm provenance](https://docs.npmjs.com/generating-provenance-statements): `npm audit signatures` checks it.
- Full threat model and the list of attacks with their tests: [SECURITY.md](https://github.com/DecoudJuan/leash/blob/main/SECURITY.md)
  and [spec/leash.md](https://github.com/DecoudJuan/leash/blob/main/spec/leash.md).

Apache-2.0.
