//// Leash: fixtures for the validator tests. Not used by any validator.

use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval
use cardano/address.{Address, Credential, Script}
use cardano/assets.{Assets}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/smart_wallet/types.{WalletDatum}
use contracts_library/smart_wallet/withdrawal_scripts/lovelace_spending_period_limit_logic.{
  SpendingPeriodState,
}
use leash/limits.{LeashLimits, limits_token_name}

pub const wallet_hash: ScriptHash =
  #"11111111111111111111111111111111111111111111111111111111"

pub const other_wallet_hash: ScriptHash =
  #"12121212121212121212121212121212121212121212121212121212"

pub const wallet_token_name = "leash-wallet"

pub const limits_policy: ScriptHash =
  #"22222222222222222222222222222222222222222222222222222222"

pub const owner_key: VerificationKeyHash =
  #"33333333333333333333333333333333333333333333333333333333"

pub const second_owner_key: VerificationKeyHash =
  #"34343434343434343434343434343434343434343434343434343434"

pub const agent_key: VerificationKeyHash =
  #"44444444444444444444444444444444444444444444444444444444"

pub const merchant_key: VerificationKeyHash =
  #"55555555555555555555555555555555555555555555555555555555"

pub const attacker_key: VerificationKeyHash =
  #"66666666666666666666666666666666666666666666666666666666"

pub const recovery_key: VerificationKeyHash =
  #"77777777777777777777777777777777777777777777777777777777"

/// The rule under test (its own stake credential hash).
pub const rule_hash: ScriptHash =
  #"88888888888888888888888888888888888888888888888888888888"

pub const cap_small: ScriptHash =
  #"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"

pub const cap_big: ScriptHash =
  #"c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2"

pub const cap_off_menu: ScriptHash =
  #"c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9c9"

pub const merchant_rule: ScriptHash =
  #"d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1"

pub const test_token_policy: ScriptHash =
  #"e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"

pub fn wallet() -> Credential {
  Script(wallet_hash)
}

pub fn wallet_address() -> Address {
  address.from_script(wallet_hash)
}

pub fn key_address(key: VerificationKeyHash) -> Address {
  address.from_verification_key(key)
}

pub fn merchant() -> Address {
  key_address(merchant_key)
}

pub fn agent() -> Address {
  key_address(agent_key)
}

pub fn recovery() -> Address {
  key_address(recovery_key)
}

pub fn ada(n: Int) -> Assets {
  assets.from_lovelace(n * 1_000_000)
}

/// The canonical data of a stateless rule.
pub fn stateless() -> Data {
  let zero: Data = 0
  zero
}

pub fn cap_state(period: Int, acc_spend: Int) -> Data {
  let state: Data = SpendingPeriodState { period, acc_spend }
  state
}

pub fn wallet_datum(spenders: Pairs<ScriptHash, Data>) -> WalletDatum {
  WalletDatum { spenders, depositors: [] }
}

/// A wallet UTxO holding `value` plus the wallet NFT.
pub fn wallet_output(value: Assets, datum: WalletDatum) -> Output {
  Output {
    address: wallet_address(),
    value: assets.add(value, wallet_hash, wallet_token_name, 1),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

pub fn pay(to: Address, value: Assets) -> Output {
  Output { address: to, value, datum: NoDatum, reference_script: None }
}

pub fn input(index: Int, output: Output) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
      output_index: index,
    },
    output,
  }
}

/// The agent's own UTxO, which pays the fee.
pub fn agent_input(index: Int, value: Assets) -> Input {
  input(index, pay(agent(), value))
}

/// A wallet spend: the wallet goes from `before` to `after`, the agent adds
/// `agent_in` from its own key and the outputs are `payouts`. The rule's data
/// stays canonical on both legs.
pub fn spend_tx(
  before: Assets,
  after: Assets,
  payouts: List<Output>,
  agent_in: Assets,
) -> Transaction {
  let datum = wallet_datum([Pair(rule_hash, stateless())])
  Transaction {
    ..placeholder,
    inputs: [input(0, wallet_output(before, datum)), agent_input(1, agent_in)],
    outputs: [wallet_output(after, datum), ..payouts],
    extra_signatories: [agent_key],
  }
}

pub fn menu() -> List<ScriptHash> {
  [cap_small, cap_big]
}

pub fn test_limits() -> LeashLimits {
  LeashLimits {
    owners: [owner_key],
    threshold: 1,
    wallet_policy: wallet_hash,
    wallet_token_name,
    cap_menu: menu(),
    required_rules: [],
    rule_menu: [merchant_rule],
    recovery: recovery(),
  }
}

/// The limits UTxO as `leash_limits` locks it.
pub fn limits_input(datum: LeashLimits) -> Input {
  input(
    7,
    Output {
      address: address.from_script(limits_policy),
      value: assets.add(ada(2), limits_policy, limits_token_name, 1),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  )
}

/// An `UpdatePermissions` from `old` to `new` spenders, signed by `signers`,
/// valid from `from` (POSIX ms).
pub fn update_tx(
  old: Pairs<ScriptHash, Data>,
  new: Pairs<ScriptHash, Data>,
  signers: List<VerificationKeyHash>,
  from: Int,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      input(0, wallet_output(ada(100), wallet_datum(old))),
      input(1, pay(key_address(owner_key), ada(5))),
    ],
    reference_inputs: [limits_input(test_limits())],
    outputs: [wallet_output(ada(100), wallet_datum(new))],
    extra_signatories: signers,
    validity_range: interval.after(from),
  }
}
