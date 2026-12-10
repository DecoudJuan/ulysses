//// `owner_deposit`: a delegated depositor rule for the contracts-library smart
//// wallet (withdraw-0, stateless).
////
//// Rule: a deposit needs `threshold` owner signatures. With an empty
//// `depositors` map anyone could deposit: a no-op deposit every block would
//// keep spending the wallet UTxO under the agent's pending payments, and junk
//// tokens would make every rule slower. The factory limits make this rule
//// required. See `spec/ulysses.md` §4f.

use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{Transaction, placeholder}
use contracts_library/smart_wallet/checks.{members_signed}
use contracts_library/smart_wallet/types.{WalletDatum}
use contracts_library/smart_wallet/withdrawal
use ulysses/testkit.{
  ada, attacker_key, input, owner_key, rule_hash, stateless, wallet_hash,
  wallet_output, wallet_token_name,
}

validator owner_deposit(
  wallet: Credential,
  wallet_token_name: AssetName,
  owners: List<VerificationKeyHash>,
  threshold: Int,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Depositor,
      withdrawal.stateless_data_valid,
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    withdrawal.reference_withdraw(
      self,
      wallet,
      wallet_token_name,
      own_hash,
      withdrawal.Depositor,
      fn(tx) { members_signed(owners, threshold, tx.extra_signatories) },
    )
  }

  else(_) {
    fail
  }
}

// --------------------------------- TESTS --------------------------------------

fn datum() -> WalletDatum {
  WalletDatum { spenders: [], depositors: [Pair(rule_hash, stateless())] }
}

fn deposit_tx(signers: List<VerificationKeyHash>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [input(0, wallet_output(ada(10), datum()))],
    outputs: [wallet_output(ada(20), datum())],
    extra_signatories: signers,
  }
}

fn run(signers: List<VerificationKeyHash>) -> Bool {
  owner_deposit.withdraw(
    Script(wallet_hash),
    wallet_token_name,
    [owner_key],
    1,
    stateless(),
    Script(rule_hash),
    deposit_tx(signers),
  )
}

test owner_can_deposit() {
  run([owner_key])
}

test stranger_cannot_deposit() fail {
  // F3: a no-op or junk deposit from anyone.
  run([attacker_key])
}

test publish_accepts_registration() {
  owner_deposit.publish(
    Script(wallet_hash),
    wallet_token_name,
    [owner_key],
    1,
    stateless(),
    RegisterCredential { credential: Script(rule_hash), deposit: Never },
    Transaction { ..placeholder, outputs: [wallet_output(ada(5), datum())] },
  )
}
