//// `ulysses_limits`: the factory limits of a Ulysses wallet, written once and
//// locked forever.
////
//// A one-shot minting policy mints a single `ulysses-limits` NFT and sends it,
//// with the `UlyssesLimits` datum, to this same script's address. The spend
//// handler always fails, so that UTxO can never move and its datum can never
//// change: not by the agent, not by the owners. `ulysses_admin` reads it as a
//// reference input.
////
//// Why a separate UTxO instead of `ulysses_admin` parameters: the wallet's script
//// hash depends on its admin, and the cap scripts' hashes depend on the wallet.
//// Keeping the cap menu in a datum breaks that cycle. This policy only depends
//// on `seed`.

use aiken/collection/dict
use aiken/collection/list
use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Transaction, placeholder,
}
use ulysses/limits.{UlyssesLimits, limits_token_name, limits_valid}
use ulysses/testkit.{ada, input, key_address, owner_key, test_limits}

validator ulysses_limits(seed: OutputReference) {
  mint(_redeemer: Data, own_policy: PolicyId, self: Transaction) {
    validate_limits_mint(seed, own_policy, self)
  }

  spend(
    _datum: Option<Data>,
    _redeemer: Data,
    _own_ref: OutputReference,
    _self: Transaction,
  ) {
    fail @"factory limits never move"
  }

  else(_) {
    fail
  }
}

/// One-shot mint of the limits NFT, locked at this script with valid limits.
pub fn validate_limits_mint(
  seed: OutputReference,
  own_policy: PolicyId,
  self: Transaction,
) -> Bool {
  expect [Pair(name, quantity)] = self.mint
    |> assets.tokens(own_policy)
    |> dict.to_pairs()
  let holders = list.filter(
    self.outputs,
    fn(output) { assets.quantity_of(output.value, own_policy, name) > 0 },
  )
  expect [holder] = holders
  expect Output { address, datum: InlineDatum(raw), reference_script: None, .. }
    = holder
  expect limits: UlyssesLimits = raw
  and {
    list.any(self.inputs, fn(input) { input.output_reference == seed }),
    name == limits_token_name,
    quantity == 1,
    address.payment_credential == Script(own_policy),
    limits_valid(limits),
  }
}

// --------------------------------- TESTS --------------------------------------

const policy: PolicyId = testkit.limits_policy

fn seed() -> OutputReference {
  input(3, testkit.pay(key_address(owner_key), ada(10))).output_reference
}

fn mint_tx(
  limits: UlyssesLimits,
  to: address.Address,
  quantity: Int,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [input(3, testkit.pay(key_address(owner_key), ada(10)))],
    outputs: [
      Output {
        address: to,
        value: assets.add(ada(2), policy, limits_token_name, quantity),
        datum: InlineDatum(limits),
        reference_script: None,
      },
    ],
    mint: assets.from_asset(policy, limits_token_name, quantity),
  }
}

test limits_mint_ok() {
  ulysses_limits.mint(
    seed(),
    Void,
    policy,
    mint_tx(test_limits(), address.from_script(policy), 1),
  )
}

test limits_mint_needs_seed() fail {
  let tx = mint_tx(test_limits(), address.from_script(policy), 1)
  ulysses_limits.mint(seed(), Void, policy, Transaction { ..tx, inputs: [] })
}

test limits_mint_only_one() fail {
  ulysses_limits.mint(
    seed(),
    Void,
    policy,
    mint_tx(test_limits(), address.from_script(policy), 2),
  )
}

test limits_must_be_locked_at_script() fail {
  ulysses_limits.mint(
    seed(),
    Void,
    policy,
    mint_tx(test_limits(), key_address(owner_key), 1),
  )
}

test limits_reject_bad_threshold() fail {
  let bad = UlyssesLimits { ..test_limits(), threshold: 2 }
  ulysses_limits.mint(
    seed(),
    Void,
    policy,
    mint_tx(bad, address.from_script(policy), 1),
  )
}

test limits_reject_empty_menu() fail {
  let bad = UlyssesLimits { ..test_limits(), cap_menu: [] }
  ulysses_limits.mint(
    seed(),
    Void,
    policy,
    mint_tx(bad, address.from_script(policy), 1),
  )
}

test limits_never_move() fail {
  ulysses_limits.spend(seed(), None, Void, seed(), placeholder)
}
