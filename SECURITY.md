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
| An owner key | Loosen rules up to the ceiling (largest cap in the menu) and pay any address up to it per period, until the owner closes the wallet towards the recovery address |
| The agent key and an owner key | Same as an owner key |
| The recovery key | Nothing, unless the wallet is closed |

## Trust assumptions

- The recovery address is a separate, cold wallet.
- The protocol fee Settings is controlled by the Leash treasury key. A fee
  change only applies after the Settings delay, and `protocol_fee` caps the
  rate at 10 %.
- The contracts-library smart wallet and Settings behave as specified
  (`docs/smart-wallet/spec.md` in that repository).

## Known limits

- Anyone can deposit into a wallet, including junk tokens (library behaviour).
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
