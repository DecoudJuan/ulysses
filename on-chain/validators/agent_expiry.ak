//// `agent_expiry`: a delegated spender rule for the contracts-library smart
//// wallet (withdraw-0, stateful but constant).
////
//// Rule: the agent's key expires. After the date in the rule's data (POSIX
//// milliseconds) the wallet pays nothing: every spend needs a finite validity
//// range that ends by that date, and the ledger only accepts a transaction
//// before its upper bound.
////
//// A date cannot come from a finite menu of script hashes, so it lives in the
//// rule's own data in the wallet datum, written by the owner when adding the
//// rule (`publish` checks it is a positive integer). On a spend the data must
//// pass through byte for byte: the agent cannot push the date forward. The
//// library keeps a kept rule's data unchanged in an update, so a new date goes
//// to the other instance (`slot` 0 or 1) and the old one is removed in the same
//// update, like `merchant_cap`. See `spec/ulysses.md` §4k and attacks A60 to
//// A62.

use aiken/interval.{Finite}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction, ValidityRange, placeholder}
use contracts_library/smart_wallet/withdrawal
use ulysses/testkit.{
  ada, agent, input, merchant, pay, rule_hash, wallet_datum, wallet_output,
}

validator agent_expiry(
  wallet: Credential,
  wallet_token_name: AssetName,
  slot: Int,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(data) { slot >= 0 && expiry_valid(data) },
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    let current =
      withdrawal.own_withdrawal_data_in(
        self,
        wallet,
        wallet_token_name,
        own_hash,
      )
    let next =
      withdrawal.own_withdrawal_data(self, wallet, wallet_token_name, own_hash)
    expect expires: Int = current
    // The date passes through unchanged, as raw data: no re-encoding trick.
    next == current && before_expiry(self.validity_range, expires)
  }

  else(_) {
    fail
  }
}

/// The data of a new instance: a positive POSIX time in milliseconds.
pub fn expiry_valid(data: Data) -> Bool {
  expect expires: Int = data
  expires > 0
}

/// The rule itself, exposed for tests: the range has a finite upper bound and
/// every instant it admits comes before `expires`.
pub fn before_expiry(range: ValidityRange, expires: Int) -> Bool {
  expect Finite(upper) = range.upper_bound.bound_type
  if range.upper_bound.is_inclusive {
    upper < expires
  } else {
    upper <= expires
  }
}

// --------------------------------- TESTS --------------------------------------
// Attack numbers (A60, ...) match the table in spec/ulysses.md §7.

/// Some instant, and an expiry a day later.
const now: Int = 1_765_000_000_000

const expires: Int = 1_765_086_400_000

fn date(ms: Int) -> Data {
  let data: Data = ms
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

fn run(tx: Transaction) -> Bool {
  agent_expiry.withdraw(
    testkit.wallet(),
    testkit.wallet_token_name,
    0,
    Void,
    Script(rule_hash),
    tx,
  )
}

test pays_before_the_expiry() {
  run(spend(date(expires), date(expires), now, now + 600_000))
}

test pays_until_just_before_the_expiry() {
  run(spend(date(expires), date(expires), expires - 600_000, expires - 1))
}

// A60: a payment after the expiry.
test rejects_after_the_expiry() fail {
  run(spend(date(expires), date(expires), expires + 1, expires + 600_000))
}

// A60: a range that starts before the expiry and ends after it.
test rejects_range_past_the_expiry() fail {
  run(spend(date(expires), date(expires), expires - 60_000, expires + 60_000))
}

// A60: the upper bound exactly at the expiry, inclusive.
test rejects_inclusive_upper_at_the_expiry() fail {
  run(spend(date(expires), date(expires), expires - 60_000, expires))
}

// A61: an open-ended validity range, valid forever.
test rejects_open_validity() fail {
  let tx = spend(date(expires), date(expires), now, now + 600_000)
  run(Transaction { ..tx, validity_range: interval.after(now) })
}

// A61: no bounds at all.
test rejects_unbounded_validity() fail {
  let tx = spend(date(expires), date(expires), now, now + 600_000)
  run(Transaction { ..tx, validity_range: interval.everything })
}

// A62: the agent pushes the date forward on a spend.
test rejects_date_pushed_forward() fail {
  run(spend(date(expires), date(expires + 365 * 86_400_000), now, now + 600_000))
}

// A62: the agent replaces the date with something that is not a date.
test rejects_date_replaced_by_other_data() fail {
  let junk: Data = [1, 2, 3]
  run(spend(date(expires), junk, now, now + 600_000))
}

// A62: even an expired wallet cannot be revived by rewriting the date.
test rejects_revival_after_the_expiry() fail {
  run(
    spend(
      date(expires),
      date(expires + 86_400_000),
      expires + 1,
      expires + 600_000,
    ),
  )
}

test publish_needs_a_positive_date() {
  and {
    expiry_valid(date(expires)),
    !expiry_valid(date(0)),
    !expiry_valid(date(-1)),
  }
}

test publish_rejects_data_that_is_not_a_date() fail {
  let junk: Data = [1]
  expiry_valid(junk)
}
