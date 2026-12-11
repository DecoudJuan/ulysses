//// `payment_hours`: a delegated spender rule for the contracts-library smart
//// wallet (withdraw-0, stateless).
////
//// Rule: the wallet pays only inside a daily window of UTC time, from `opens`
//// to `closes` milliseconds into the day. A window may cross midnight
//// (`opens > closes`, e.g. 11:00 to 01:00 UTC). The transaction's validity
//// range must be finite and lie entirely inside one opening of the window, so
//// whenever the ledger accepts the transaction it is inside the hours.
////
//// The window is a parameter, so every instance has its own script hash and
//// the factory limits list a few of them in their rule menu (like the
//// approval thresholds). See `spec/ulysses.md` §4i and attacks A54 to A56.

use aiken/fuzz
use aiken/interval.{Finite}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction, ValidityRange, placeholder}
use contracts_library/smart_wallet/withdrawal
use ulysses/testkit.{
  ada, agent, merchant, pay, rule_hash, spend_tx, stateless, wallet_datum,
  wallet_output,
}

/// Milliseconds in a day.
pub const day: Int = 86_400_000

validator payment_hours(
  wallet: Credential,
  wallet_token_name: AssetName,
  opens: Int,
  closes: Int,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(data) {
        hours_valid(opens, closes) && withdrawal.stateless_data_valid(data)
      },
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    withdrawal.reference_withdraw(
      self,
      wallet,
      wallet_token_name,
      own_hash,
      withdrawal.Spender,
      fn(tx) { inside_hours(tx.validity_range, opens, closes) },
    )
  }

  else(_) {
    fail
  }
}

/// Both ends are times of day and the window is neither empty nor all day.
pub fn hours_valid(opens: Int, closes: Int) -> Bool {
  and {
    opens >= 0,
    opens < day,
    closes >= 0,
    closes < day,
    opens != closes,
  }
}

/// The rule itself, exposed for tests: both bounds are finite and the whole
/// range lies in the latest opening of the window at or before its lower
/// bound.
pub fn inside_hours(range: ValidityRange, opens: Int, closes: Int) -> Bool {
  expect Finite(lower) = range.lower_bound.bound_type
  expect Finite(upper) = range.upper_bound.bound_type
  // Length of the window, also when it crosses midnight.
  let length = ( closes - opens + day ) % day
  // The latest opening at or before `lower` (floor division), and its close.
  let opened = ( lower - opens ) / day * day + opens
  let closed = opened + length
  and {
    hours_valid(opens, closes),
    lower >= opened,
    lower < closed,
    if range.upper_bound.is_inclusive {
      upper < closed
    } else {
      upper <= closed
    },
  }
}

// --------------------------------- TESTS --------------------------------------
// Attack numbers (A54, ...) match the table in spec/ulysses.md §7.

const hour: Int = 3_600_000

/// Midnight UTC of some day.
const midnight: Int = 1_765_065_600_000

/// 12:00 to 21:00 UTC (9 to 18 in Argentina).
const office_opens: Int = 12 * hour

const office_closes: Int = 21 * hour

/// 11:00 to 01:00 UTC (8 to 22 in Argentina): crosses midnight.
const late_opens: Int = 11 * hour

const late_closes: Int = hour

fn tx_between(from: Int, until: Int) -> Transaction {
  Transaction {
    ..spend_tx(ada(100), ada(95), [pay(merchant(), ada(5))], ada(5)),
    validity_range: interval.between(from, until),
  }
}

fn run(tx: Transaction, opens: Int, closes: Int) -> Bool {
  payment_hours.withdraw(
    testkit.wallet(),
    testkit.wallet_token_name,
    opens,
    closes,
    stateless(),
    Script(rule_hash),
    tx,
  )
}

fn office(from: Int, until: Int) -> Bool {
  run(tx_between(from, until), office_opens, office_closes)
}

fn late(from: Int, until: Int) -> Bool {
  run(tx_between(from, until), late_opens, late_closes)
}

test pays_inside_the_hours() {
  office(midnight + 14 * hour, midnight + 14 * hour + 600_000)
}

test pays_from_the_opening_instant() {
  office(midnight + 12 * hour, midnight + 12 * hour + 600_000)
}

test pays_up_to_the_closing_instant() {
  // `between` makes the upper bound inclusive: one millisecond before 21:00.
  office(midnight + 20 * hour, midnight + 21 * hour - 1)
}

test pays_on_any_day() {
  office(midnight + 40 * day + 13 * hour, midnight + 40 * day + 13 * hour + 1)
}

// A54: before the window opens.
test rejects_before_opening() fail {
  office(midnight + 11 * hour, midnight + 11 * hour + 600_000)
}

// A54: after the window closes.
test rejects_after_closing() fail {
  office(midnight + 22 * hour, midnight + 22 * hour + 600_000)
}

// A55: a range that starts inside and ends after the close.
test rejects_range_straddling_the_close() fail {
  office(midnight + 20 * hour + 55 * 60_000, midnight + 21 * hour + 60_000)
}

// A55: a range that starts before the opening and ends inside.
test rejects_range_straddling_the_opening() fail {
  office(midnight + 11 * hour + 59 * 60_000, midnight + 12 * hour + 60_000)
}

// A55: a range from today's window to tomorrow's, across the closed hours.
test rejects_range_across_two_openings() fail {
  office(midnight + 13 * hour, midnight + day + 13 * hour)
}

// A55: the upper bound exactly at the close, inclusive.
test rejects_inclusive_upper_at_the_close() fail {
  office(midnight + 20 * hour, midnight + 21 * hour)
}

test accepts_exclusive_upper_at_the_close() {
  let range =
    interval.Interval {
      lower_bound: interval.IntervalBound {
        bound_type: Finite(midnight + 20 * hour),
        is_inclusive: True,
      },
      upper_bound: interval.IntervalBound {
        bound_type: Finite(midnight + 21 * hour),
        is_inclusive: False,
      },
    }
  inside_hours(range, office_opens, office_closes)
}

// A56: an open-ended validity range.
test rejects_open_upper_bound() fail {
  let tx = tx_between(midnight + 14 * hour, midnight + 14 * hour + 1)
  run(
    Transaction { ..tx, validity_range: interval.after(midnight + 14 * hour) },
    office_opens,
    office_closes,
  )
}

// A56: no lower bound.
test rejects_open_lower_bound() fail {
  let tx = tx_between(midnight + 14 * hour, midnight + 14 * hour + 1)
  run(
    Transaction {
      ..tx,
      validity_range: interval.before(midnight + 14 * hour + 1),
    },
    office_opens,
    office_closes,
  )
}

// A56: the whole time line.
test rejects_unbounded_range() fail {
  let tx = tx_between(midnight + 14 * hour, midnight + 14 * hour + 1)
  run(
    Transaction { ..tx, validity_range: interval.everything },
    office_opens,
    office_closes,
  )
}

test window_across_midnight_before_midnight() {
  late(midnight + 23 * hour, midnight + 23 * hour + 600_000)
}

test window_across_midnight_after_midnight() {
  late(midnight + day + 30 * 60_000, midnight + day + 40 * 60_000)
}

test window_across_midnight_spanning_midnight() {
  late(midnight + day - 600_000, midnight + day + 600_000)
}

test window_across_midnight_at_the_opening() {
  late(midnight + 11 * hour, midnight + 11 * hour + 1)
}

// A54: inside the closed hours of a window that crosses midnight.
test window_across_midnight_rejects_the_night() fail {
  late(midnight + 3 * hour, midnight + 3 * hour + 600_000)
}

// A55: from 00:50 to 01:10, past the close of a window across midnight.
test window_across_midnight_rejects_straddling_the_close() fail {
  late(midnight + 50 * 60_000, midnight + 70 * 60_000)
}

// A28: the rule's data must stay the canonical marker.
test rejects_rewritten_rule_data() fail {
  let tx = tx_between(midnight + 14 * hour, midnight + 14 * hour + 1)
  let junk: Data = 7
  run(
    Transaction {
      ..tx,
      outputs: [
        wallet_output(ada(95), wallet_datum([Pair(rule_hash, junk)])),
        pay(merchant(), ada(5)),
        pay(agent(), ada(4)),
      ],
    },
    office_opens,
    office_closes,
  )
}

test publish_rejects_bad_windows() {
  and {
    hours_valid(office_opens, office_closes),
    hours_valid(late_opens, late_closes),
    !hours_valid(office_opens, office_opens),
    !hours_valid(-1, office_closes),
    !hours_valid(office_opens, day),
  }
}

test unbounded_ranges_never_reach_the_window() fail {
  inside_hours(placeholder.validity_range, office_opens, office_closes)
}

// Property: a one-minute payment at any minute of the day passes exactly when
// that minute is inside 12:00 to 21:00 UTC.
test prop_accepts_iff_inside_office_hours(minute via fuzz.int_between(0, 1438)) {
  let from = midnight + 9 * day + minute * 60_000
  let range = interval.between(from, from + 60_000)
  inside_hours(range, office_opens, office_closes) == (
    minute >= 12 * 60 && minute + 1 < 21 * 60
  )
}
