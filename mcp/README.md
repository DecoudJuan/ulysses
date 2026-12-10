# ulysses-wallet

MCP server for [Ulysses](https://github.com/DecoudJuan/ulysses): a Cardano wallet for AI agents whose limits are
enforced by the chain, not by the agent.

Give your agent (Claude Desktop, Cursor, Claude Code, your own) a budget. It pays APIs, data and compute by
itself, inside rules a smart contract checks on every payment: a budget per period, allowed merchants only,
never to itself, an owner's signature for big payments. If the agent is tricked by a prompt injection, or its
key is stolen, the most it can lose is what is left of the period's budget, and only to the allowed merchants.

Preprod only for now. Not audited.

> **Not on npm yet.** The package is built and tested but has not been published, so do not run
> `npx ulysses-wallet`: until this notice is gone, that name on npm is not ours. Use it from this repository.
> Build it with `just build-on-chain && just -f mcp/Justfile build` and replace `npx ulysses-wallet` below
> with `node /path/to/ulysses/mcp/dist/bin.js` (and `npx -y ulysses-wallet@0.2.0` in a client config with
> `"command": "node", "args": ["/path/to/ulysses/mcp/dist/bin.js"]`).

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

There is no owner tool, on purpose. Changing rules, unfreezing and approving are done by the owner in the Ulysses
app with the owner's own wallet. The server holds the agent key and nothing else.

## Install

```sh
npx ulysses-wallet init
```

creates `~/.ulysses/agent.key` (the agent's recovery phrase, mode 600) and `~/.ulysses/config.json`, and prints the
agent's address. The owner registers that address as the wallet's agent in the Ulysses app. Send the agent address
a few ADA for fees; keep it small, that key has no rules of its own.

Then add the server to your client, with the version pinned:

**Claude Desktop** (`claude_desktop_config.json`) and **Cursor** (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "ulysses": { "command": "npx", "args": ["-y", "ulysses-wallet@0.2.0"] }
  }
}
```

On Windows, if the client cannot start `npx` directly, use `"command": "cmd", "args": ["/c", "npx", "-y", "ulysses-wallet@0.2.0"]`.

**Claude Code**: `claude mcp add ulysses -- npx -y ulysses-wallet@0.2.0`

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
- Pin the version in your client config. The package is published with
  [npm provenance](https://docs.npmjs.com/generating-provenance-statements): `npm audit signatures` checks it.
- Full threat model and the list of attacks with their tests: [SECURITY.md](https://github.com/DecoudJuan/ulysses/blob/main/SECURITY.md)
  and [spec/ulysses.md](https://github.com/DecoudJuan/ulysses/blob/main/spec/ulysses.md).

Apache-2.0.
