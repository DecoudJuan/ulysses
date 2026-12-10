//// `protocol_fee`: a delegated spender rule for the contracts-library smart
//// wallet (withdraw-0, stateless). It is how Leash earns money.
////
//// Rule: on every spend that takes lovelace out of the wallet, the protocol's
//// fee address receives at least `max(min_fee, outflow * bps / 10_000)`. The
//// agent pays the fee from its own key, so `merchant_only` is unaffected.
////
//// The rate, the minimum and the address live in a contracts-library Settings
//// instance owned by the protocol (read as a reference input). Settings applies
//// changes only after its delay, so users see a fee change coming and can leave
//// first. The factory limits list this rule in `required_rules`, so an owner
//// cannot drop it. See `spec/leash.md` §4d.

use cardano/address.{Address, Credential, Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}
use contracts_library/smart_wallet/withdrawal
use leash/flow
use leash/testkit.{ada, agent, key_address, merchant, pay, spend_tx}

/// The protocol fee, stored as the Settings `current` value.
pub type FeeConfig {
  /// Fee in basis points of the wallet's lovelace outflow (30 = 0.3 %).
  bps: Int,
  /// Minimum fee in lovelace (an output needs about 1 ADA anyway).
  min_fee: Int,
  /// Where the fee goes.
  address: Address,
}

validator protocol_fee(
  wallet: Credential,
  wallet_token_name: AssetName,
  fee_settings_policy: PolicyId,
  fee_settings_token_name: AssetName,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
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
      withdrawal.Spender,
      fn(tx) {
        let settings = get_settings_datum(
          tx,
          fee_settings_policy,
          fee_settings_token_name,
        )
        expect config: FeeConfig = settings.current
        fee_paid(tx, wallet, wallet_token_name, config)
      },
    )
  }

  else(_) {
    fail
  }
}

/// The fee owed for a given lovelace outflow.
pub fn fee_for(outflow: Int, config: FeeConfig) -> Int {
  let pct = outflow * config.bps / 10_000
  if pct > config.min_fee {
    pct
  } else {
    config.min_fee
  }
}

/// The rule itself, exposed for tests.
pub fn fee_paid(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  config: FeeConfig,
) -> Bool {
  let outflow = assets.lovelace_of(
    flow.wallet_outflow(self, wallet, wallet_token_name),
  )
  let paid = assets.lovelace_of(
    flow.paid_to(self.outputs, wallet, [config.address]),
  )
  and {
    config.bps >= 0,
    config.bps <= 1_000,
    config.min_fee >= 0,
    outflow <= 0 || paid >= fee_for(outflow, config),
  }
}

// --------------------------------- TESTS --------------------------------------

const treasury_key = #"99999999999999999999999999999999999999999999999999999999"

fn config() -> FeeConfig {
  FeeConfig { bps: 30, min_fee: 1_000_000, address: key_address(treasury_key) }
}

fn payment(fee_lovelace: Int) -> Transaction {
  spend_tx(
    ada(1000),
    ada(500),
    [
      pay(merchant(), ada(500)),
      pay(key_address(treasury_key), assets.from_lovelace(fee_lovelace)),
    ],
    ada(5),
  )
}

test fee_is_percentage_above_minimum() {
  // 0.3 % of 500 tADA = 1.5 tADA.
  fee_for(500_000_000, config()) == 1_500_000
}

test fee_has_a_minimum() {
  fee_for(10_000_000, config()) == 1_000_000
}

test pays_fee_ok() {
  fee_paid(
    payment(1_500_000),
    testkit.wallet(),
    testkit.wallet_token_name,
    config(),
  )
}

test missing_fee_rejected() fail {
  fee_paid(
    payment(1_000_000),
    testkit.wallet(),
    testkit.wallet_token_name,
    config(),
  )
}

test no_outflow_no_fee() {
  let tx = spend_tx(ada(100), ada(100), [pay(agent(), ada(4))], ada(5))
  fee_paid(tx, testkit.wallet(), testkit.wallet_token_name, config())
}

test excessive_rate_rejected() fail {
  fee_paid(
    payment(500_000_000),
    testkit.wallet(),
    testkit.wallet_token_name,
    FeeConfig { ..config(), bps: 5_000 },
  )
}
