# Security review: clauses §10 to §12 (2026-12-11)

Scope: `payment_hours`, `payment_count` and `agent_expiry`
(`on-chain/validators/`), how they reach the factory menus (`ulysses_limits`
datum, `ulysses_admin` tests), the off-chain builders (`off-chain/src/ulysses/`
`scripts.ts`, `wallet.ts`, `deploy.ts`) and the owner UI (`frontend/src/`
`components/SettingsModal.tsx`, `ClausesTab.tsx`, `ContractCard.tsx`,
`ulysses/deployment.ts`). Branch `feat/clause-catalog`. The review followed the
Cortex appsec playbook `security-review`: threat model, access control,
injection and XSS, input validation, report. HTTP headers and dependencies were
out of scope because the change touches neither. Two passes were made: the
author's, and an independent one by a reviewer who started from the code, not
from the author's conclusions.

## Verdict: GO

No critical, high or medium finding. The three low findings found in UI and
input validation were fixed on the branch: LOW-1 and LOW-3 directly, LOW-2
partly (see below).

## Threat model (what changed)

- **Assets.** The wallet's ADA, and the owner's control over the rules.
- **Actors.** The agent key, which may be stolen or prompt-injected, an owner
  key, and anyone at all who can register a stake credential.
- **New inputs.**
  - The validity range of a spend, which the agent chooses.
  - The rule data in the wallet datum: a count, and a date the owner sets.
  - The deployment record (`hoursMenu`, `paymentCountMenu`).
- **Where untrusted data crosses.**
  - The agent writes the next datum on every spend. Each rule must check it.
  - The agent picks the validity range. Each rule must bound it.
  - The record reaches the web through zod.

## Verified

1. **The agent key alone bypasses none of the three clauses.**
   - Open and infinite ranges:
     - `payment_hours` and `payment_count` expect finite lower and upper bounds.
     - `agent_expiry` expects a finite upper bound.
   - Crossing a boundary:
     - `payment_hours` anchors the opening at the lower bound and requires the
       whole range inside it, inclusive and exclusive upper bounds included.
     - `payment_count` requires both bounds to fall in one period.
     - The ledger only accepts a transaction while now is inside its range, so
       the charged window or period is always the current one.
   - Bounds in the past: a lower bound far in the past or negative forces the
     upper bound into the past, and the ledger rejects the transaction.
   - Integer arithmetic: Aiken `/` and `%` compile to `divideInteger` and
     `modInteger`, which round down. `payment_hours` also checks
     `lower >= opened`.
   - Rewriting the state on a spend:
     - The count must grow by exactly one, never go over the maximum, and
       never move to another period.
     - The expiry date must pass through as raw data (`next == current`).
     - The hours rule keeps the canonical `0` marker (library
       `reference_withdraw`).
   - Removing or adding a rule:
     - On a spend, the library requires the same spender keys and only one
       NFT continuation.
     - On a freeze, `members_freeze` requires every old entry, byte for byte,
       plus exactly one empty merchant slot.
   - Tests: attacks A54 to A63 in `spec/ulysses.md` §7, plus admin tests
     `agent_cannot_*`.
2. **No brick.**
   - `Close` and `UpdatePermissions` do not run spender rules, and all three
     rules accept their own unregistration when they leave (`role_removed`).
   - An exhausted count or a passed expiry only stops the agent. An owner can
     remove the rule or move the date to the other slot.
   - Somebody may register a credential ahead of time. That is only griefing:
     `sendUpdateRules` unregisters and registers it in the same update.
3. **The publish checks are enough.**
   - Hours: a valid time of day and `opens != closes`.
   - Count: `interval > 0`, `max > 0`, and a state of `0/0`.
   - Expiry: a positive integer.
   - Adding any of them takes the owners' M of N, and the hash must be in the
     menu.
4. **Off-chain is consistent with the chain.**
   - A count state is encoded like a cap state. `rulesFromChain` matches the
     new menus first, so the next datum is `(end, count + 1 | 1)`.
   - `clauseValidity` keeps an honest payment inside the window and before the
     expiry. Slot rounding never moves the start before the opening.
   - The devnet test shows one honest payment passing all three clauses and one
     refusal for each.
5. **The frontend is fine.**
   - zod accepts the new rules and menus.
   - There is no raw HTML.
   - The review screen lists every §10 to §12 change in Argentina time (UTC-3,
     no daylight saving). Each button's tooltip shows the UTC hours.

## Findings

| # | Severity | Where | Issue | Status |
|---|---|---|---|---|
| LOW-1 | Low (CWE-451) | `SettingsModal.tsx`, `rules.ts` `withHours`/`withExpiry` | A wallet with two windows or two expiries, which a CLI or MCP can set up, showed only one of them. Editing replaced all of them without saying so, so the owner could sign an unlisted loosening. | Fixed: the review screen lists the windows and expiries an edit removes. |
| LOW-2 | Low (CWE-681) | `wallet.ts` `decodeWalletDatum` (`Number(...)`) | An expiry above 2^53 ms, which only an owner could set from another tool, would be re-encoded differently and payments would fail. It fails closed. | Partly fixed: the builder (`expiryData`) and zod (`int`) accept only safe integers. The decoder still uses `Number` (accepted). |
| LOW-3 | Low (CWE-20) | `frontend/src/ulysses/deployment.ts` | A record with an empty window (`from == to`) passed zod, then made the menu builder throw and broke every screen. | Fixed: zod refuses it. |
| INFO-1 | Info | `ulysses_admin.ak` tests `count_state` | The count state is built as a list instead of the real constructor. The admin never decodes it, so the tests stay valid. | Accepted |
| INFO-2 | Info | `payment_count` | Changing the maximum, which swaps the script, restarts the count. This is an owner action and the UI says so. | By design (spec §8) |
| INFO-3 | Info | `payment_count` | It counts spends, not outputs. The caps and the merchant list bound the value. | By design (spec §8) |
| INFO-4 | Info | `wallet.ts` `buildPay` | Within a second of a window's close or the expiry, the range can come out empty and the payment fails to build. That is availability, not a bypass. | Accepted |

Not a security finding, but found by the tests: the limits UTxO now holds 8
tADA, up from 6. Its datum lists 8 more menu hashes and the old amount was
below the min-UTxO.

## Could not verify

- How Mesh rounds `until` to a slot. The on-chain checks hold either way: the
  worst case is a refused build, not a bypass.
- The source of the compiled smart wallet validator. Its behavior was taken
  from `checks.ak` and its documentation.
- Behavior on preprod. Nothing was deployed. The devnet end-to-end test is the
  evidence.

## Accepted risk

INFO-1 to INFO-4 and the decoder part of LOW-2 are accepted for the hackathon
(2026-12-11). None of them lets the agent move more value or pay outside the
clauses.
