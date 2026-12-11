//// `payment_count`: a delegated spender rule for the contracts-library smart
//// wallet (withdraw-0, stateful).
////
//// Rule: the wallet makes at most `max_payments` payments per period. A
//// payment is one spend of the wallet (one transaction), whatever it pays. The
//// period is the same fixed `[start, end)` bucket of `interval` milliseconds as
//// the library's `lovelace_spending_period_limit` and `merchant_cap`, so it
//// lines up with the wallet's cap.
////
//// The count lives in the rule's own data in the wallet datum. The maximum is
//// a parameter, so each value of the menu has its own script hash and the
//// factory limits list them in their rule menu. See `spec/ulysses.md` §4j and
//// attacks A57 to A59.

use aiken/fuzz
use aiken/interval.{Finite}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction, placeholder}
use contracts_library/smart_wallet/withdrawal
use ulysses/testkit.{
  ada, agent, input, merchant, pay, rule_hash, wallet_datum, wallet_output,
}

/// The rule's data: the end of the charged period (`0`: none started yet) and
/// how many payments were made in it.
pub type PaymentCountState {
  period: Int,
  count: Int,
}

validator payment_count(
  wallet: Credential,
  wallet_token_name: AssetName,
  interval: Int,
  max_payments: Int,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(data) { interval > 0 && max_payments > 0 && initial_state_valid(data) },
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    expect current: PaymentCountState =
      withdrawal.own_withdrawal_data_in(
        self,
        wallet,
        wallet_token_name,
        own_hash,
      )
    expect next: PaymentCountState =
      withdrawal.own_withdrawal_data(self, wallet, wallet_token_name, own_hash)
    count_holds(self, interval, max_payments, current, next)
  }

  else(_) {
    fail
  }
}

/// A new instance starts with no period and no payment.
pub fn initial_state_valid(data: Data) -> Bool {
  expect state: PaymentCountState = data
  state.period == 0 && state.count == 0
}

/// The rule itself, exposed for tests.
///
/// 1. Both validity bounds are finite and lie in the same period, so the
///    charged period contains the whole transaction.
/// 2. The period never goes back; a later one starts the count again.
/// 3. The count grows by exactly one and stays within the maximum.
pub fn count_holds(
  self: Transaction,
  interval: Int,
  max_payments: Int,
  current: PaymentCountState,
  next: PaymentCountState,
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
  let expected =
    if current.period == period {
      current.count + 1
    } else {
      1
    }
  and {
    interval > 0,
    same_period,
    period >= current.period,
    next.period == period,
    next.count == expected,
    expected <= max_payments,
  }
}

// --------------------------------- TESTS --------------------------------------
// Attack numbers (A57, ...) match the table in spec/ulysses.md §7.

const hour: Int = 3_600_000

/// Ten minutes into the second hour.
const now: Int = 4_200_000

/// The end of the second hour: the period `now` belongs to.
const end: Int = 7_200_000

fn state(period: Int, count: Int) -> Data {
  let data: Data = PaymentCountState { period, count }
  data
}

fn spend(before: Data, after: Data, from: Int, until: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      input(0, wallet_output(ada(100), wallet_datum([Pair(rule_hash, before)]))),
      input(1, pay(agent(), ada(10))),
    ],
    outputs: [
      wallet_output(ada(97), wallet_datum([Pair(rule_hash, after)])),
      pay(merchant(), ada(3)),
    ],
    validity_range: interval.between(from, until),
  }
}

/// At most three payments per hour.
fn run(tx: Transaction) -> Bool {
  payment_count.withdraw(
    testkit.wallet(),
    testkit.wallet_token_name,
    hour,
    3,
    Void,
    Script(rule_hash),
    tx,
  )
}

test first_payment_counts_one() {
  run(spend(state(0, 0), state(end, 1), now, now + 60_000))
}

test counts_up_to_the_maximum() {
  run(spend(state(end, 2), state(end, 3), now, now + 60_000))
}

// A57: one payment more than the maximum in the period.
test rejects_over_the_maximum() fail {
  run(spend(state(end, 3), state(end, 4), now, now + 60_000))
}

// A57: the agent writes a count that did not grow.
test rejects_count_not_growing() fail {
  run(spend(state(end, 2), state(end, 2), now, now + 60_000))
}

// A58: the agent resets the count within the same period.
test rejects_count_reset_in_the_period() fail {
  run(spend(state(end, 3), state(end, 1), now, now + 60_000))
}

// A58: the agent writes a negative count to buy room.
test rejects_negative_count() fail {
  run(spend(state(end, 1), state(end, -5), now, now + 60_000))
}

test a_new_period_starts_again() {
  // Three payments in the first hour: the second starts from this one.
  run(spend(state(hour, 3), state(end, 1), now, now + 60_000))
}

// A59: a validity range that spans two periods.
test rejects_range_across_periods() fail {
  run(spend(state(end, 0), state(end, 1), now, end + 60_000))
}

// A59: going back to an earlier period to reset the count.
test rejects_period_going_back() fail {
  run(spend(state(10_800_000, 3), state(end, 1), now, now + 60_000))
}

// A59: recording a future period, so the next one looks continuing or new.
test rejects_recording_another_period() fail {
  run(spend(state(end, 1), state(10_800_000, 1), now, now + 60_000))
}

// A59: an open-ended validity range.
test rejects_open_validity() fail {
  let tx = spend(state(end, 0), state(end, 1), now, now + 60_000)
  run(Transaction { ..tx, validity_range: interval.after(now) })
}

test initial_state_must_be_empty() {
  and {
    initial_state_valid(state(0, 0)),
    !initial_state_valid(state(0, 1)),
    !initial_state_valid(state(end, 0)),
  }
}

// Property: whatever was already paid in the period, the rule accepts the
// next payment exactly when it is within the maximum.
test prop_accepts_iff_within_maximum(already via fuzz.int_between(0, 10)) {
  let before: PaymentCountState = PaymentCountState { period: end, count: already }
  let after: PaymentCountState =
    PaymentCountState { period: end, count: already + 1 }
  let tx = spend(before, after, now, now + 60_000)
  count_holds(tx, hour, 3, before, after) == ( already + 1 <= 3 )
}
