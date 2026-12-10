# Leash: protocol specification

Leash is a wallet with on-chain spending rules for AI agents. An owner funds the
wallet and gives an agent a key. The agent pays merchants on its own, but only
inside rules that the Cardano ledger enforces: a budget per period, an allow
list of merchants, never to itself. If the agent's key is stolen, the most it
can lose is one period's budget. If the owner's key is stolen, factory limits
that nobody can change bound the damage too.

Leash is built on the contracts-library **smart wallet** and **Settings**
contracts. Leash adds six validators of its own (§4) and composes them with
the library's `lovelace_spending_period_limit` rule.

## 1. Actors

| Actor | Credential | Can |
|---|---|---|
| Owner | key (M of N supported) | create the wallet, change its rules within the factory limits, freeze it, rotate or revoke the agent key, close it towards the recovery address |
| Agent | hot key, the only member of the wallet config | sign payments, only inside the rules; pays the transaction fee and the protocol fee from its own key |
| Merchant | address | receive payments |
| Protocol treasury | key | own the protocol fee Settings; change the fee (after the Settings delay) |
| Anyone | none | deposit into the wallet (`depositors` is empty) |
| Attacker | assumed to hold the agent key, or even the owner key | try to take funds out |

## 2. Assets

- **Wallet NFT** (`leash-wallet`, policy = smart wallet script hash): identifies the wallet UTxO.
- **Wallet config Settings NFT**: holds `WalletConfig { members: [agent], threshold: 1 }`.
- **Limits NFT** (`leash-limits`, policy = `leash_limits`): marks the factory limits UTxO.
- **Protocol fee Settings NFT**: holds `FeeConfig { bps, min_fee, address }`.
- **tADA** in the wallet: the budget.

## 3. Components

| Component | Origin | Parameters |
|---|---|---|
| Smart wallet | contracts-library, as is | seed, wallet config Settings, token name, `admin = leash_admin` |
| Wallet config Settings | contracts-library, as is | seed, propose/apply auth = owner, apply delay |
| Protocol fee Settings | contracts-library, as is | seed, propose/apply auth = treasury, apply delay |
| `lovelace_spending_period_limit` (the cap) | contracts-library, as is | wallet, interval, `max_spend`; one instance per menu value |
| `leash_limits` | Leash | seed |
| `leash_admin` | Leash | `leash_limits` policy |
| `merchant_only` | Leash | wallet, slot (0, 1 or 2); the merchant list is the rule's data |
| `protocol_fee` | Leash | wallet, protocol fee Settings |
| `big_payment_approval` | Leash | wallet, threshold (from a menu), owners, owner threshold |
| `owner_deposit` | Leash (depositor rule) | wallet, owners, owner threshold |

Rules in the wallet's `spenders` map compose with AND: every spend invokes all
of them (`withdrawals_invoked`). Adding a rule never loosens the wallet.

## 4. Leash validators

### 4a. `merchant_only` (spender rule, stateless)
Everything the wallet loses in a spend reaches an allowed merchant, per asset:
`paid_to(merchants) >= wallet_in - wallet_out`. It measures value flow, not
destinations, so the agent's change output needs no permission and the agent
still cannot pay itself. It also requires:
- `no_hidden_outflows` (library): no proposal procedures, no treasury donation,
  no deposit-taking certificate, because value can leave through the
  transaction balance without appearing in any output;
- no script-locked input other than the wallet, so one merchant output cannot
  satisfy two wallets (double satisfaction);
- outputs at the wallet's own credential never count as merchant payments.

The merchant list is the rule's own data in the wallet datum (a spend can never
change it), not a parameter, so every instance has a hash known when the wallet
is created. A wallet has three instances (slots 0, 1, 2): freezing adds a slot
with an empty list; a new list goes to a free slot and the old one is removed in
the same update. Only outputs without a datum or reference script count as
payments, so a script merchant cannot be paid with a datum that names someone
else.

### 4b. `leash_admin` (the wallet's `admin`, withdraw-0)
The smart wallet asks its admin to authorize mint, `UpdatePermissions` and
`Close`. `leash_admin` reads the factory limits (§4e) from a reference input
and approves only if:
1. `threshold` of `owners` signed (the agent key alone never can);
2. on create or update, the wallet keeps at least one cap from `cap_menu`, so
   the largest menu value is a ceiling on what the wallet can lose per period;
3. on create or update, every hash in `required_rules` is still present, and
   every rule in the wallet (spenders and depositors) comes from `cap_menu`,
   `rule_menu` or `required_rules`: a stolen owner key cannot add a rule that
   never approves and refuses to be unregistered, which would lock the wallet
   (and even `Close`) for good;
4. on update, a menu cap that is removed has not spent anything in the
   current period (otherwise swapping caps would reset the period's budget);
5. on close, the recovery address receives everything the wallet held, with no
   hidden outflows and no other script input.

The library already guarantees that kept rules keep their data, that added
rules are published (their `publish` validates the initial state), and that an
update cannot remove value from the wallet.

### 4c. `big_payment_approval` (spender rule, stateless)
A spend that makes the wallet lose more than `threshold` lovelace also needs
`owner_threshold` owner signatures. It only adds an approval; every other rule
still runs.

### 4d. `protocol_fee` (spender rule, stateless)
Every spend with a lovelace outflow pays `max(min_fee, outflow * bps / 10000)`
to the fee address, read from the protocol fee Settings (reference input).
`bps` is capped at 1000 (10 %) and `min_fee` at 5 ADA. The agent pays it from
its own key. Because Settings applies changes only after its delay, users see a
fee change coming. Being required in every wallet, this rule also carries two
guards for all payments: only ADA may leave the wallet (the caps, the approval
threshold and the fee measure lovelace, so tokens must not leave around them),
and no other script input may share the fee output.

### 4f. `owner_deposit` (depositor rule, stateless, required)
A deposit needs owner signatures. Open deposits would let anyone spend and
recreate the wallet UTxO every block (the agent's payments would keep failing)
or fill it with junk tokens that make every rule slower.

### 4e. `leash_limits` (one-shot mint + always-failing spend)
Mints one `leash-limits` NFT into a UTxO at its own address with the
`LeashLimits` datum: owners, threshold, wallet policy and token name, cap menu,
required rules, recovery address. The spend handler always fails, so the
limits can never change. The same address stores the reference scripts.

Why a UTxO and not parameters: the wallet hash depends on its admin, and the
cap hashes depend on the wallet. A datum written after the wallet hash is known
breaks that cycle; the limits policy depends only on a seed.

## 5. Transactions

| Transaction | Signed by | Scripts | Effect |
|---|---|---|---|
| Launch protocol fee | treasury | Settings mint | `FeeConfig` on chain (once per protocol) |
| Launch wallet config | owner | Settings mint | `members = [agent]` |
| Mint limits | owner | `leash_limits` mint, `leash_admin` registration | factory limits locked forever |
| Publish reference scripts | owner | none | wallet, admin and rule scripts citable |
| Create wallet | owner | smart wallet mint, `leash_admin`, rule registrations | wallet NFT + first rules |
| Deposit | anyone | smart wallet `Deposit` | adds funds |
| Pay | agent | smart wallet `Spend`, every rule, config and fee Settings as reference inputs | pays a merchant, advances the cap state, pays the protocol fee |
| Tighten / loosen / freeze | owner | smart wallet `UpdatePermissions`, `leash_admin`, (de)registrations | rules replaced in one transaction |
| Rotate or revoke agent | owner | Settings propose, then apply after the delay | new `members` |
| Close | owner | smart wallet `Close` + burn, `leash_admin`, deregistrations | everything to the recovery address |

## 6. Invariants

| # | Invariant | Enforced by |
|---|---|---|
| I1 | The wallet loses at most `max_spend` per period for every cap present | library cap |
| I2 | Everything the wallet loses reaches an allowed merchant | `merchant_only` |
| I3 | The agent cannot pay itself from the wallet | `merchant_only` |
| I4 | No spend without a current member's signature | library (M of N from Settings) |
| I5 | A revoked agent key cannot spend | Settings + I4 |
| I6 | Only the owners change rules or close | `leash_admin` |
| I7 | The wallet always carries a cap from the menu | `leash_admin` |
| I8 | Swapping caps never resets the period's budget | `leash_admin` |
| I9 | Required rules (the protocol fee) cannot be removed | `leash_admin` |
| I10 | Closing sends everything to the recovery address | `leash_admin` |
| I11 | The factory limits never change | `leash_limits` |
| I12 | Big payments need an owner signature when the clause is on | `big_payment_approval` |
| I13 | Every payment pays the protocol fee | `protocol_fee` |

## 7. Attacks and the tests that show they fail

Aiken tests live next to each validator. The end-to-end test runs every
ledger-level case on a Yaci devnet
(`off-chain/src/leash/leash.integration.test.ts`).

| # | Attack | Defense | Tests |
|---|---|---|---|
| A1 | Prompt injection: "send 30 ADA to addr_X" | I2 | `rejects_unlisted_recipient`, e2e |
| A2 | Stolen agent key pays itself | I3 | `rejects_self_payment`, e2e |
| A3 | Drain slowly | I1 | e2e (over the cap) |
| A5 | Double satisfaction with a second wallet | I2 | `rejects_second_wallet_input` |
| A7 | Leak tokens while covering ADA | I2 per asset | `rejects_token_leak` |
| A10 | A revoked or rotated agent key keeps paying | I5 | e2e (rotate, then the old key is refused) |
| A11 | Non-owner changes rules | I6 | `non_owner_cannot_update` |
| A12 | The agent changes its own rules | I6 | `agent_cannot_update_permissions`, e2e |
| A13 | Stolen owner key removes every cap | I7 | `cannot_remove_every_cap`, e2e |
| A14 | Stolen owner key closes to itself | I10 | `close_to_other_address_rejected`, `close_short_to_recovery_rejected`, e2e |
| A17 | Raise the cap to a value off the menu | I7 | `cap_not_in_menu_rejected`, e2e |
| A19 | Value out through the balance (proposal, certificate, donation) | I2, I10 | `rejects_proposal_deposit_leak`, `rejects_cert_deposit_leak`, `rejects_treasury_donation`, `close_with_treasury_donation_rejected` |
| A25 | Swap caps to reset the budget | I8 | `swap_cap_after_spending_rejected`, e2e |
| A26 | Owner drops the protocol fee | I9 | `cannot_remove_required_rule`, e2e |
| A27 | Pay without the protocol fee | I13 | `missing_fee_rejected` |
| A28 | Tamper with a rule's data on a spend | library + rule | `rejects_rewritten_rule_data` |
| A22 | Big payment without the owner, or split to dodge the threshold | I12, I1 (the cap still bounds split payments) | `big_payment_without_owner_rejected`, `big_payment_with_owner_ok`, e2e |
| A21 | So many clauses that no payment fits in a transaction | builders refuse more than MAX_CLAUSES (12); 15 fit on mainnet | [docs/costs.md](../docs/costs.md), off-chain check |
| A30 | Tokens leave around the ADA caps, approval and fee | `protocol_fee` (required) allows only ADA outflow | `token_outflow_rejected` |
| A31 | Stolen owner key adds a rule that never approves and cannot be removed (permanent lock) | `leash_admin` accepts only rules from the factory menus | `cannot_add_a_rule_outside_the_menu`, `cannot_add_an_unknown_depositor` |
| A32 | Anyone deposits every block, or junk tokens | `owner_deposit` (required) | `stranger_cannot_deposit`, e2e |
| A33 | Pay a script merchant with a datum naming the attacker | only datum-free outputs count | `payment_with_datum_does_not_count` |
| A34 | Two wallets share one fee output | `protocol_fee` rejects other script inputs | `second_script_input_rejected` |
| A35 | Treasury sets a huge minimum fee | `min_fee` capped at 5 ADA | `excessive_min_fee_rejected` |
| A29 | Fake factory limits | `leash_admin` reads them only at the limits script with its NFT | `rejects_missing_limits`, `rejects_limits_at_wrong_address` |

Property test: `prop_accepts_iff_merchant_covers_loss` checks, for random
splits of a payment, that `merchant_only` accepts exactly when the merchant
receives everything the wallet lost.

## 8. Trust assumptions and known limits

- The contracts-library is beta and not audited; neither is Leash.
- With the owner key, an attacker can loosen rules up to the ceiling (the
  largest menu cap) and pay any address up to that amount per period. The owner
  then closes the wallet: funds can only go to the recovery address, which is
  assumed to be a separate cold wallet.
- Allowed merchants can charge up to the cap; Leash bounds who and how much,
  not the quality of the service.
- Freezing is immediate; rotating or revoking the agent key waits for the
  Settings delay.
- Deposits need an owner (`owner_deposit`).
- Budgets are in ADA: tokens cannot leave the wallet through a payment (they
  leave only when the wallet is closed to the recovery address).
- ADA sent to the wallet address without going through a deposit does not
  carry the wallet NFT and stays locked: always deposit through Leash.
- All caps of a wallet share one interval (the deploy uses a single interval).
- An independent adversarial review (2026-12-10) found and we fixed A30 to A35.
- Reference scripts are stored at the `leash_limits` address and can never be
  removed; their min-UTxO ADA stays locked.
- In the demo the agent key lives in the browser.
- Rule descriptors are stored next to their reference scripts so any client can
  rebuild the active rules from the chain; a descriptor is trusted only if it
  hashes to that script. In production it lives
  where the agent runs (server, CLI, MCP).
