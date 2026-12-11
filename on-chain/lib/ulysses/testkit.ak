//// Ulysses: fixtures for the validator tests. Not used by any validator.

use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval
use cardano/address.{Address, Credential, Script}
use cardano/assets.{Assets}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use contracts_library/smart_wallet/types.{WalletConfig, WalletDatum}
use contracts_library/smart_wallet/withdrawal_scripts/lovelace_spending_period_limit_logic.{
  SpendingPeriodState,
}
use ulysses/limits.{UlyssesLimits, limits_token_name}

pub const wallet_hash: ScriptHash =
  #"11111111111111111111111111111111111111111111111111111111"

pub const other_wallet_hash: ScriptHash =
  #"12121212121212121212121212121212121212121212121212121212"

pub const wallet_token_name = "ulysses-wallet"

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

/// A second merchant slot, free: the one a freeze adds.
pub const freeze_slot: ScriptHash =
  #"d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2"

/// A menu rule that is not a merchant slot (an approval threshold).
pub const approval_rule: ScriptHash =
  #"d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3"

/// The new clauses: a payment hours window, a payment count, and the two
/// instances of the agent key expiry.
pub const hours_rule: ScriptHash =
  #"d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5"

pub const count_rule: ScriptHash =
  #"d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6"

pub const expiry_slot: ScriptHash =
  #"d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7"

pub const other_expiry_slot: ScriptHash =
  #"d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8d8"

pub const settings_policy: ScriptHash =
  #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

pub const settings_token_name = "settings"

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

pub fn test_limits() -> UlyssesLimits {
  UlyssesLimits {
    owners: [owner_key],
    threshold: 1,
    wallet_policy: wallet_hash,
    wallet_token_name,
    cap_menu: menu(),
    required_rules: [],
    rule_menu: [
      merchant_rule, freeze_slot, approval_rule, hours_rule, count_rule,
      expiry_slot, other_expiry_slot,
    ],
    recovery: recovery(),
    freeze_rules: [merchant_rule, freeze_slot],
    settings_policy,
    settings_token_name,
  }
}

/// The wallet config Settings UTxO, with `members` (threshold 1) as its
/// current value, held under `policy`.
pub fn settings_input(
  policy: ScriptHash,
  members: List<VerificationKeyHash>,
) -> Input {
  let config: Data = WalletConfig { members, threshold: 1 }
  input(
    8,
    Output {
      address: address.from_script(policy),
      value: assets.add(ada(3), policy, settings_token_name, 1),
      datum: InlineDatum(
        SettingsDatum { current: config, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  )
}

/// The data of a merchant rule with an empty list: a frozen wallet.
pub fn no_merchants() -> Data {
  let nobody: List<Address> = []
  let data: Data = nobody
  data
}

/// An `UpdatePermissions` signed by the wallet's members instead of an owner:
/// the limits and the wallet config are reference inputs, and the fee comes
/// from the agent.
pub fn freeze_tx(
  old: Pairs<ScriptHash, Data>,
  new: Pairs<ScriptHash, Data>,
  signers: List<VerificationKeyHash>,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      input(0, wallet_output(ada(100), wallet_datum(old))),
      agent_input(1, ada(5)),
    ],
    reference_inputs: [
      limits_input(test_limits()),
      settings_input(settings_policy, [agent_key]),
    ],
    outputs: [wallet_output(ada(100), wallet_datum(new))],
    extra_signatories: signers,
  }
}

/// The limits UTxO as `ulysses_limits` locks it.
pub fn limits_input(datum: UlyssesLimits) -> Input {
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
