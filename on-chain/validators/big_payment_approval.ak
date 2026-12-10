//// `big_payment_approval`: a delegated spender rule for the contracts-library
//// smart wallet (withdraw-0, stateless).
////
//// Rule: a spend that makes the wallet lose more than `threshold` lovelace also
//// needs `owner_threshold` owner signatures. Small payments go through with the
//// agent's key alone. The owner's signature only adds an approval: every other
//// rule of the wallet still runs. See `spec/ulysses.md` §4c.

use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/checks.{members_signed}
use contracts_library/smart_wallet/withdrawal
use ulysses/flow
use ulysses/testkit.{
  ada, agent, merchant, owner_key, pay, rule_hash, spend_tx, stateless,
}

validator big_payment_approval(
  wallet: Credential,
  wallet_token_name: AssetName,
  threshold: Int,
  owners: List<VerificationKeyHash>,
  owner_threshold: Int,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(data) { threshold > 0 && withdrawal.stateless_data_valid(data) },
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
      fn(tx) {
        approved_if_big(
          tx,
          wallet,
          wallet_token_name,
          threshold,
          owners,
          owner_threshold,
        )
      },
    )
  }

  else(_) {
    fail
  }
}

/// The rule itself, exposed for tests.
pub fn approved_if_big(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  threshold: Int,
  owners: List<VerificationKeyHash>,
  owner_threshold: Int,
) -> Bool {
  let lost = assets.lovelace_of(
    flow.wallet_outflow(self, wallet, wallet_token_name),
  )
  lost <= threshold || members_signed(
    owners,
    owner_threshold,
    self.extra_signatories,
  )
}

// --------------------------------- TESTS --------------------------------------

fn check(lost: Int, signers: List<VerificationKeyHash>) -> Bool {
  let tx = spend_tx(
    ada(100),
    ada(100 - lost),
    [pay(merchant(), ada(lost)), pay(agent(), ada(4))],
    ada(5),
  )
  big_payment_approval.withdraw(
    testkit.wallet(),
    testkit.wallet_token_name,
    5_000_000,
    [owner_key],
    1,
    stateless(),
    Script(rule_hash),
    Transaction { ..tx, extra_signatories: signers },
  )
}

test small_payment_without_owner_ok() {
  check(5, [testkit.agent_key])
}

test big_payment_without_owner_rejected() fail {
  check(15, [testkit.agent_key])
}

test big_payment_with_owner_ok() {
  check(15, [testkit.agent_key, owner_key])
}
