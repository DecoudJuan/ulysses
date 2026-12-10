# Security

Leash is a hackathon project built on a beta library. **Neither Leash nor the
contracts-library is audited.** Do not use it with real funds yet.

## Threat model

Leash assumes the agent will be compromised: prompt injection, a leaked key, a
buggy loop. The ledger, not the agent, enforces the rules. The full model, with
every attack and the test that shows it fails, is in
[`spec/leash.md`](spec/leash.md) §7.

| If an attacker holds | The most they can do |
|---|---|
| The agent key | Pay allowed merchants up to the cap of the current period |
| The agent key and a prompt | Same: instructions in data cannot change on-chain rules |
| An owner key | Loosen rules within the factory menus up to the ceiling (largest cap) and pay any address up to it per period, until the owner closes the wallet towards the recovery address. It cannot add rules outside the menus, so it cannot lock the wallet |
| The agent key and an owner key | Same as an owner key |
| The recovery key | Nothing, unless the wallet is closed |

## Trust assumptions

- The recovery address is a separate, cold wallet.
- The protocol fee Settings is controlled by the Leash treasury key. A fee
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

## Known limits

- Deposits need an owner signature; ADA sent to the wallet address without a
  deposit does not carry the wallet NFT and stays locked.
- Budgets are in ADA: tokens cannot leave through payments, only on close.
- Replacing a cap starts the new cap's counter at zero. To prevent abuse,
  `leash_admin` only lets a cap be removed when it has not spent anything in
  the current period.
- Reference scripts stay locked forever at the `leash_limits` address, with
  their min-UTxO ADA.
- Rotating or revoking the agent key waits for the wallet config Settings
  delay; freezing is immediate.
- In the demo the agent key lives in the browser.

## Reporting

Open a private security advisory on this repository, or write to the
maintainers listed in the README.
