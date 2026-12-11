//// `merchant_cap`: a delegated spender rule for the contracts-library smart
//// wallet (withdraw-0, stateful).
////
//// Rule: each listed merchant can receive at most `max_lovelace` per period
//// from the wallet (per merchant, not in total). The period is the same fixed
//// `[start, end)` bucket of `interval` milliseconds that the library's
//// `lovelace_spending_period_limit` uses, so it lines up with the wallet's cap.
////
//// The merchants, their maxima and what each one received this period live in
//// the rule's own data in the wallet datum (like `merchant_only`), so the
//// script hash of each instance is known when the wallet is created and the
//// factory limits can list it in their rule menu. A wallet has two instances
//// (`slot` 0 and 1): the library keeps a kept rule's data unchanged in an
//// update, so a new set of caps goes to the other slot and the old one is
//// removed in the same update.
////
//// What it counts: the lovelace of every output whose payment credential is
//// the merchant's, whatever its stake part or datum, except outputs back to the
//// wallet. Counting by payment credential means a different stake part, a
//// datum or splitting the payment in two outputs cannot dodge the cap. Value
//// the agent pays the merchant from its own key also counts: that can only
//// make the rule stricter. See `spec/ulysses.md` §4 and attacks A48 to A52.

use aiken/collection/list
use aiken/fuzz
use aiken/interval.{Finite}
use cardano/address.{Address, Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{InlineDatum, Output, Transaction, placeholder}
use contracts_library/smart_wallet/withdrawal
use ulysses/testkit.{
  ada, agent, input, key_address, merchant, pay, rule_hash, wallet_datum,
  wallet_output,
}

/// One merchant and its budget: at most `max_lovelace` per period, of which
/// `spent` has been received in the period the state belongs to.
pub type MerchantCap {
  merchant: Address,
  max_lovelace: Int,
  spent: Int,
}

/// The rule's data: the end of the charged period (`0`: none started yet) and
/// one entry per merchant.
pub type MerchantCapsState {
  period: Int,
  caps: List<MerchantCap>,
}

validator merchant_cap(
  wallet: Credential,
  wallet_token_name: AssetName,
  interval: Int,
  slot: Int,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(data) { slot >= 0 && interval > 0 && initial_state_valid(data) },
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    expect current: MerchantCapsState =
      withdrawal.own_withdrawal_data_in(
        self,
        wallet,
        wallet_token_name,
        own_hash,
      )
    expect next: MerchantCapsState =
      withdrawal.own_withdrawal_data(self, wallet, wallet_token_name, own_hash)
    caps_hold(self, wallet, interval, current, next)
  }

  else(_) {
    fail
  }
}

/// A new instance starts with no period and nothing received, and every budget
/// is non-negative.
pub fn initial_state_valid(data: Data) -> Bool {
  expect state: MerchantCapsState = data
  and {
    state.period == 0,
    list.all(
      state.caps,
      fn(cap) { cap.spent == 0 && cap.max_lovelace >= 0 },
    ),
  }
}

/// The rule itself, exposed for tests.
///
/// 1. Both validity bounds are finite and lie in the same period, so the
///    charged period contains the whole transaction (as in the library's
///    period cap).
/// 2. The period never goes back; a later one starts every merchant at zero.
/// 3. The merchants and their maxima never change on a spend; each `spent`
///    grows by exactly what that merchant receives and stays within its max.
pub fn caps_hold(
  self: Transaction,
  wallet: Credential,
  interval: Int,
  current: MerchantCapsState,
  next: MerchantCapsState,
) -> Bool {
  expect Finite(lower) = self.validity_range.lower_bound.bound_type
  expect Finite(upper) = self.validity_range.upper_bound.bound_type
  let period = ( lower / interval + 1 ) * interval
  let same_period =
    if self.validity_range.upper_bound.is_inclusive {
      upper < period
    } else {
      upper <= period
    }
  let continuing = current.period == period
  and {
    interval > 0,
    same_period,
    period >= current.period,
    next.period == period,
    steps_hold(self.outputs, wallet, current.caps, next.caps, continuing),
  }
}

fn steps_hold(
  outputs: List<Output>,
  wallet: Credential,
  before: List<MerchantCap>,
  after: List<MerchantCap>,
  continuing: Bool,
) -> Bool {
  when (before, after) is {
    ([], []) -> True
    ([b, ..bs], [a, ..rest]) -> {
      let received = received_by(outputs, wallet, b.merchant)
      let expected =
        if continuing {
          b.spent + received
        } else {
          received
        }
      and {
        a.merchant == b.merchant,
        a.max_lovelace == b.max_lovelace,
        a.spent == expected,
        expected <= b.max_lovelace,
        steps_hold(outputs, wallet, bs, rest, continuing),
      }
    }
    _ -> False
  }
}

/// Lovelace sent to `merchant`'s payment credential, in any output that is not
/// the wallet's own.
pub fn received_by(
  outputs: List<Output>,
  wallet: Credential,
  merchant: Address,
) -> Int {
  list.foldl(
    outputs,
    0,
    fn(output, acc) {
      let credential = output.address.payment_credential
      if credential == merchant.payment_credential && credential != wallet {
        acc + assets.lovelace_of(output.value)
      } else {
        acc
      }
    },
  )
}

// --------------------------------- TESTS --------------------------------------
// Attack numbers (A48, ...) match the table in spec/ulysses.md §7.

const hour: Int = 3_600_000

/// Ten minutes into the second hour.
const now: Int = 4_200_000

/// The end of the second hour: the period `now` belongs to.
const end: Int = 7_200_000

fn state(period: Int, spent: Int) -> MerchantCapsState {
  MerchantCapsState {
    period,
    caps: [
      MerchantCap { merchant: merchant(), max_lovelace: 5_000_000, spent },
    ],
  }
}

/// A spend paying `payouts`, valid from `from` to `until`, with the rule going
/// from `before` to `after`.
fn spend(
  before: MerchantCapsState,
  after: MerchantCapsState,
  payouts: List<Output>,
  from: Int,
  until: Int,
) -> Transaction {
  let d_in: Data = before
  let d_out: Data = after
  Transaction {
    ..placeholder,
    inputs: [
      input(0, wallet_output(ada(100), wallet_datum([Pair(rule_hash, d_in)]))),
      input(1, pay(agent(), ada(10))),
    ],
    outputs: [
      wallet_output(ada(90), wallet_datum([Pair(rule_hash, d_out)])),
      ..payouts
    ],
    validity_range: interval.between(from, until),
  }
}

fn run(tx: Transaction) -> Bool {
  merchant_cap.withdraw(
    testkit.wallet(),
    testkit.wallet_token_name,
    hour,
    0,
    Void,
    Script(rule_hash),
    tx,
  )
}

fn paying(n: Int) -> List<Output> {
  [pay(merchant(), ada(n))]
}

test pays_within_the_merchant_cap() {
  run(spend(state(0, 0), state(end, 3_000_000), paying(3), now, now + 60_000))
}

test accumulates_in_the_same_period() {
  run(
    spend(
      state(end, 1_000_000),
      state(end, 4_000_000),
      paying(3),
      now,
      now + 60_000,
    ),
  )
}

test reaching_the_cap_exactly_is_ok() {
  run(
    spend(
      state(end, 2_000_000),
      state(end, 5_000_000),
      paying(3),
      now,
      now + 60_000,
    ),
  )
}

// A48: more than the merchant's budget in one period.
test rejects_over_the_merchant_cap() fail {
  run(
    spend(
      state(end, 3_000_000),
      state(end, 6_000_000),
      paying(3),
      now,
      now + 60_000,
    ),
  )
}

// A48: under-reporting what the merchant received.
test rejects_under_reported_spent() fail {
  run(
    spend(
      state(end, 3_000_000),
      state(end, 3_000_000),
      paying(3),
      now,
      now + 60_000,
    ),
  )
}

test a_new_period_starts_at_zero() {
  // Spent 5 tADA in the first hour: the second starts from this payment.
  run(
    spend(
      state(hour, 5_000_000),
      state(end, 3_000_000),
      paying(3),
      now,
      now + 60_000,
    ),
  )
}

// A49: splitting the payment in two outputs.
test rejects_split_outputs_over_the_cap() fail {
  run(
    spend(
      state(end, 0),
      state(end, 3_000_000),
      [pay(merchant(), ada(3)), pay(merchant(), ada(3))],
      now,
      now + 60_000,
    ),
  )
}

// A50: the same payment credential with another stake part still counts.
test counts_another_stake_part() fail {
  let disguised =
    Address {
      payment_credential: merchant().payment_credential,
      stake_credential: Some(
        address.Inline(address.VerificationKey(testkit.attacker_key)),
      ),
    }
  run(
    spend(state(end, 0), state(end, 0), [pay(disguised, ada(6))], now, now + 60_000),
  )
}

// A50: an output with a datum still counts.
test counts_outputs_with_a_datum() fail {
  let with_datum = Output { ..pay(merchant(), ada(6)), datum: InlineDatum(42) }
  run(spend(state(end, 0), state(end, 0), [with_datum], now, now + 60_000))
}

// A51: a spend cannot change a merchant's maximum.
test rejects_raised_max_on_a_spend() fail {
  let raised =
    MerchantCapsState {
      period: end,
      caps: [
        MerchantCap {
          merchant: merchant(),
          max_lovelace: 50_000_000,
          spent: 6_000_000,
        },
      ],
    }
  run(spend(state(end, 0), raised, paying(6), now, now + 60_000))
}

// A51: a spend cannot swap the merchant for another address.
test rejects_swapped_merchant_on_a_spend() fail {
  let swapped =
    MerchantCapsState {
      period: end,
      caps: [
        MerchantCap {
          merchant: key_address(testkit.attacker_key),
          max_lovelace: 5_000_000,
          spent: 0,
        },
      ],
    }
  run(spend(state(end, 0), swapped, paying(6), now, now + 60_000))
}

// A51: a spend cannot drop a merchant from the list.
test rejects_dropped_merchant_on_a_spend() fail {
  run(
    spend(
      state(end, 0),
      MerchantCapsState { period: end, caps: [] },
      paying(6),
      now,
      now + 60_000,
    ),
  )
}

// A52: a validity range that spans two periods.
test rejects_range_across_periods() fail {
  run(
    spend(state(end, 0), state(end, 3_000_000), paying(3), now, end + 60_000),
  )
}

// A52: going back to an earlier period to reset the budget.
test rejects_period_going_back() fail {
  run(
    spend(
      state(10_800_000, 5_000_000),
      state(end, 3_000_000),
      paying(3),
      now,
      now + 60_000,
    ),
  )
}

// A52: an open-ended validity range.
test rejects_open_validity() fail {
  let tx =
    spend(state(end, 0), state(end, 3_000_000), paying(3), now, now + 60_000)
  run(Transaction { ..tx, validity_range: interval.after(now) })
}

test other_recipients_do_not_count() {
  run(
    spend(
      state(end, 0),
      state(end, 0),
      [pay(key_address(testkit.attacker_key), ada(9))],
      now,
      now + 60_000,
    ),
  )
}

test initial_state_must_be_empty() {
  let ok: Data =
    MerchantCapsState {
      period: 0,
      caps: [
        MerchantCap { merchant: merchant(), max_lovelace: 5_000_000, spent: 0 },
      ],
    }
  let used: Data = state(0, 1_000_000)
  let started: Data = state(end, 0)
  let negative: Data =
    MerchantCapsState {
      period: 0,
      caps: [MerchantCap { merchant: merchant(), max_lovelace: -1, spent: 0 }],
    }
  and {
    initial_state_valid(ok),
    !initial_state_valid(used),
    !initial_state_valid(started),
    !initial_state_valid(negative),
  }
}

// Property: whatever the merchant already received and receives now, the rule
// accepts exactly the transitions that stay within its maximum.
test prop_accepts_iff_within_cap(
  amounts via fuzz.both(fuzz.int_between(0, 20), fuzz.int_between(0, 20)),
) {
  let (already, now_paying) = amounts
  let before = state(end, already * 1_000_000)
  let after = state(end, ( already + now_paying ) * 1_000_000)
  let tx = spend(before, after, paying(now_paying), now, now + 60_000)
  caps_hold(tx, testkit.wallet(), hour, before, after) == (
    already + now_paying <= 5
  )
}
