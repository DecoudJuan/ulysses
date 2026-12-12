# Security

Ulysses is a hackathon project built on a beta library. **Neither Ulysses nor the
contracts-library is audited.** Do not use it with real funds yet.

## Threat model

Ulysses assumes the agent will be compromised: prompt injection, a leaked key, a
buggy loop. The ledger, not the agent, enforces the rules. The full model, with
every attack and the test that shows it fails, is in
[`spec/ulysses.md`](spec/ulysses.md) §7.

| If an attacker holds | The most they can do |
|---|---|
| The agent key | Pay allowed merchants up to the cap of the current period (and, when those clauses are on, no more than the per-payment cap at once and each merchant's own budget per period, only inside the payment hours, at most the allowed number of payments per period and never after the agent key expiry), and freeze the wallet (never unfreeze it) |
| The agent key and a prompt | Same: instructions in data cannot change on-chain rules |
| An owner key | Loosen rules within the factory menus up to the ceiling (largest cap) and pay any address up to it per period, until the owner closes the wallet towards the recovery address. It cannot add rules outside the menus, so it cannot lock the wallet |
| The agent key and an owner key | Same as an owner key |
| The recovery key | Nothing, unless the wallet is closed |

## The agent's side

The MCP server, the x402 client and the request queue are not trusted by the
validators: they make the wallet usable and they answer an attack early, but
the limit is on chain. What they add, and what they deliberately lack
([`spec/ulysses.md`](spec/ulysses.md) §9):

- **No owner action in the MCP server.** It holds the agent key only. The agent
  can ask (an approval) and can stop itself (a freeze); changing rules,
  unfreezing and approving are done by the owner in the app, with the owner's
  wallet. Tool annotations are hints for the client, not access control.
- **The owner signs what the transaction does, not what the agent says.** An
  approval request is stored under the hash of its bytes and shown decoded
  from its bytes; the agent's note is displayed apart, as unverified text.
  Links are built from the app URL in the deployment record, never from a tool
  argument.
- **`ulysses_fetch` is not an open HTTP client.** It only reaches the paid
  services registered in the deployment record, each tied to its merchant
  address, over https, without redirects, up to `max_ada` per call. That closes
  SSRF, exfiltration through a URL and a foreign page charging a listed
  merchant's address.
- **A prompt injection is answered in four layers:** service answers are handed
  to the model as framed, cut data; a payment to an address that arrived in
  such data and is not a merchant is blocked, the wallet freezes itself on
  chain and the owner gets a signed notice; any other payment outside the rules
  is refused before it is sent; and the validators refuse it regardless.
- **The queue holds no secrets and no accounts.** It accepts only signed items
  and says which key signed each, so the app shows what the wallet's agent
  sent and nothing else. It can be flooded or emptied by a stranger (KV has no
  strong consistency or quotas per caller); the cost is a lost request or
  notice, never funds. The approval link carries the transaction itself, so
  approving works without the queue.

## Trust assumptions

- The recovery address is a separate, cold wallet.
- The protocol fee Settings is controlled by the Ulysses treasury key. A fee
  change only applies after the Settings delay, and `protocol_fee` caps the
  rate at 10 %.
- The contracts-library smart wallet and Settings behave as specified
  (`docs/smart-wallet/spec.md` in that repository).

## Independent review

On 2026-12-10 an adversarial review by a separate agent, who had not seen the
design, tried to break the validators. It found six issues, all fixed with
tests (spec attacks A30 to A35): tokens leaving around the ADA caps, a
permanent lock through a rule that refuses removal, open deposits, payments to
script merchants with a foreign datum, a fee shared by two wallets, and an
unbounded minimum fee. It confirmed the cap-swap fix, validity ranges, double
satisfaction, hidden outflows and spoofed reference inputs as safe.

Before the agent got its own freeze path, the design went through a second
adversarial review and a hostile critique of the whole agent-side plan. What
changed because of them: the freeze must add exactly one entry (an update that
adds nothing would let a stolen key respend the wallet every block), only
merchant slots listed in the factory limits qualify (never a cap, whose made-up
state could not be removed later), the value and address must not change, a
slot registered ahead of time by a stranger cannot block a freeze, `ulysses_fetch`
was narrowed from "any URL" to registered services, and the automatic freeze
only reacts to addresses that arrived through those services (attacks A36 to
A47).

## Known limits

- Deposits need an owner signature; ADA sent to the wallet address without a
  deposit does not carry the wallet NFT and stays locked.
- Budgets are in ADA: tokens cannot leave through payments, only on close.
- Replacing a cap starts the new cap's counter at zero. To prevent abuse,
  `ulysses_admin` only lets a cap be removed when it has not spent anything in
  the current period.
- Reference scripts stay locked forever at the `ulysses_limits` address, with
  their min-UTxO ADA.
- Rotating or revoking the agent key waits for the wallet config Settings
  delay; freezing is immediate.
- In the demo the agent key lives in the browser. With the MCP server it lives
  in a file on the user's machine (`~/.ulysses/agent.key`, mode 600; on Windows
  the folder's own permissions apply), readable by anything running as that
  user. Keep only fee money on that key. If it leaks: freeze first, then rotate.
- A stolen agent key can freeze the wallet, or get in the way of an owner's
  transaction by respending the wallet UTxO with payments of zero. Neither
  loses funds; revoking the key ends both.
- Chained agent payments (the next one built on the outputs of the previous
  one, before it is in a block) change no validator: each transaction is
  checked on its own, and if an earlier one in the chain is not accepted the
  later ones fail with it. Nothing leaves the rules.
- A wallet made with `ulysses-wallet create` has its agent-key rotation
  authority in a payer key that is deleted after creation, so that agent key
  cannot be rotated: freeze, close to the recovery address (your Lace) and
  create a new wallet. The services Worker's wallet registry holds public data
  only, and the web app recomputes and checks it on chain before opening a
  wallet.
- The demo services serve cheap resources as soon as the network accepts the
  payment (before a block), which a payer could race with a conflicting
  transaction. gpu-api waits for the block. See
  [`docs/x402-cardano.md`](docs/x402-cardano.md).
- The injection tripwire only sees addresses written out in a service's answer.
  One that is split or encoded goes unnoticed, and the payment is then refused
  by the rules like any other.

## Reporting

Open a private security advisory on this repository, or write to the
maintainers listed in the README.
