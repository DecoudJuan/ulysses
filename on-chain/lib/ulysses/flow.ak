//// Ulysses: value-flow helpers shared by the validators.
////
//// The rules measure where the wallet's value goes instead of which addresses
//// appear in the transaction, so the agent's own change output never has to be
//// allowed.

use aiken/collection/list
use cardano/address.{Address, Credential, VerificationKey}
use cardano/assets.{AssetName, Assets}
use cardano/transaction.{NoDatum, Output, Transaction}
use contracts_library/smart_wallet/checks.{sum_at_credential}

/// What the wallet loses in this transaction, per asset: the value of its
/// NFT-bearing inputs minus the value of its NFT-bearing outputs. Positive
/// quantities left the wallet; negative ones were added to it.
pub fn wallet_outflow(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
) -> Assets {
  let w_in = sum_at_credential(
    list.map(self.inputs, fn(input) { input.output }),
    wallet,
    wallet_token_name,
  )
  let w_out = sum_at_credential(self.outputs, wallet, wallet_token_name)
  assets.merge(w_in, assets.negate(w_out))
}

/// Total value of the outputs sent to one of `addresses`. Outputs at the wallet's
/// own payment credential never count, even if the wallet address is listed,
/// and neither do outputs carrying a datum or a reference script: a payment to
/// a script merchant with a datum naming someone else could be claimed by them.
pub fn paid_to(
  outputs: List<Output>,
  wallet: Credential,
  addresses: List<Address>,
) -> Assets {
  list.foldl(
    outputs,
    assets.zero,
    fn(output, acc) {
      if and {
        output.address.payment_credential != wallet,
        output.datum == NoDatum,
        output.reference_script == None,
        list.has(addresses, output.address),
      } {
        assets.merge(acc, output.value)
      } else {
        acc
      }
    },
  )
}

/// Every positive quantity in `owed` is matched by at least as much in `paid`.
pub fn covers(paid: Assets, owed: Assets) -> Bool {
  list.all(
    assets.flatten(owed),
    fn(triple) {
      let (policy, name, quantity) = triple
      quantity <= 0 || assets.quantity_of(paid, policy, name) >= quantity
    },
  )
}

/// Every input other than the wallet's own sits at a key address. This keeps a
/// second script-locked wallet out of the transaction, so one payment output can
/// never be counted by two wallets (double satisfaction).
pub fn only_key_inputs_besides(self: Transaction, wallet: Credential) -> Bool {
  list.all(
    self.inputs,
    fn(input) {
      let credential = input.output.address.payment_credential
      credential == wallet || when credential is {
        VerificationKey(_) -> True
        _ -> False
      }
    },
  )
}

/// Only ADA leaves the wallet: no other asset has a positive outflow. Ulysses
/// budgets are in ADA (the caps, the approval threshold and the fee measure
/// lovelace), so tokens must not be able to leave around them.
pub fn ada_only_outflow(outflow: Assets) -> Bool {
  list.all(
    assets.flatten(outflow),
    fn(triple) {
      let (policy, _, quantity) = triple
      policy == assets.ada_policy_id || quantity <= 0
    },
  )
}
