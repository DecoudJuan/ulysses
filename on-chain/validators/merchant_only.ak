//// `merchant_only`: a delegated spender rule for the contracts-library smart
//// wallet (withdraw-0, stateless).
////
//// Rule: everything the wallet loses in a spend reaches an allowed merchant.
//// It measures value flow per asset instead of checking destinations, so the
//// agent's own change output does not need to be allowed and the agent still
//// cannot pay itself. See `spec/ulysses.md` §4.
////
//// The merchant list lives in the rule's own data in the wallet datum, not in a
//// parameter, so the script hash of each instance is known when the wallet is
//// created and the factory limits can list it in their rule menu. A wallet has
//// three instances (`slot` 0, 1, 2): one active, one to freeze (an empty
//// list: rules compose with AND, so nothing can leave) and one to switch to a
//// new merchant list in a single update.

use aiken/collection/list
use aiken/fuzz
use cardano/address.{Address, Credential, Script, VerificationKey}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate, RegisterCredential, UnregisterCredential}
use cardano/governance.{NicePoll, ProposalProcedure}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, Transaction, placeholder,
}
use contracts_library/smart_wallet/withdrawal
use contracts_library/smart_wallet/withdrawal_scripts/hidden_outflow_logic.{
  no_hidden_outflows,
}
use ulysses/flow
use ulysses/testkit.{
  ada, agent, attacker_key, input, key_address, merchant, other_wallet_hash, pay,
  rule_hash, spend_tx, stateless, test_token_policy, wallet_address,
  wallet_datum, wallet_output,
}

validator merchant_only(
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
      fn(data) { slot >= 0 && merchants_valid(data) },
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    let data_in = withdrawal.own_withdrawal_data_in(
      self,
      wallet,
      wallet_token_name,
      own_hash,
    )
    let data_out = withdrawal.own_withdrawal_data(
      self,
      wallet,
      wallet_token_name,
      own_hash,
    )
    expect merchants: List<Address> = data_in
    and {
      // A spend never rewrites the list; only an owner's update can.
      data_out == data_in,
      merchants_cover_outflow(self, wallet, wallet_token_name, merchants),
    }
  }

  else(_) {
    fail
  }
}

/// The rule's data is a list of addresses.
pub fn merchants_valid(data: Data) -> Bool {
  expect _merchants: List<Address> = data
  True
}

/// The rule itself, exposed for tests and property tests.
///
/// 1. No value leaves through the transaction balance (proposal or certificate
///    deposits, treasury donations): those bypass `outputs` entirely.
/// 2. No other script-locked input, so no second wallet can count the same
///    merchant output (double satisfaction).
/// 3. For every asset, the merchants receive at least what the wallet lost.
pub fn merchants_cover_outflow(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  merchants: List<Address>,
) -> Bool {
  and {
    no_hidden_outflows(self),
    flow.only_key_inputs_besides(self, wallet),
    flow.covers(
      flow.paid_to(self.outputs, wallet, merchants),
      flow.wallet_outflow(self, wallet, wallet_token_name),
    ),
  }
}

// --------------------------------- TESTS --------------------------------------
// Attack numbers (A1, A2, ...) match the table in spec/ulysses.md §7.

/// Run the rule with `merchants` as its data on both wallet legs.
fn check(merchants: List<Address>, tx: Transaction) -> Bool {
  let data: Data = merchants
  let with_data = fn(output: Output) {
    if output.address == wallet_address() {
      Output {
        ..output,
        datum: InlineDatum(wallet_datum([Pair(rule_hash, data)])),
      }
    } else {
      output
    }
  }
  merchant_only.withdraw(
    testkit.wallet(),
    testkit.wallet_token_name,
    0,
    stateless(),
    Script(rule_hash),
    Transaction {
      ..tx,
      inputs: list.map(
        tx.inputs,
        fn(i) { Input { ..i, output: with_data(i.output) } },
      ),
      outputs: list.map(tx.outputs, with_data),
    },
  )
}

/// Wallet 100 -> 90, 10 to the merchant, the agent pays the fee from its own 5.
fn honest_payment() -> Transaction {
  spend_tx(
    ada(100),
    ada(90),
    [pay(merchant(), ada(10)), pay(agent(), ada(4))],
    ada(5),
  )
}

test pays_listed_merchant() {
  check([merchant()], honest_payment())
}

test rejects_unlisted_recipient() fail {
  // A1: prompt injection, "send 10 to addr_X".
  check(
    [merchant()],
    spend_tx(
      ada(100),
      ada(90),
      [pay(key_address(attacker_key), ada(10)), pay(agent(), ada(4))],
      ada(5),
    ),
  )
}

test rejects_self_payment() fail {
  // A2: stolen agent key, the agent pays itself from the wallet.
  check(
    [merchant()],
    spend_tx(ada(100), ada(90), [pay(agent(), ada(14))], ada(5)),
  )
}

test rejects_partial_cover() fail {
  // Half to the merchant, half kept by the agent.
  check(
    [merchant()],
    spend_tx(
      ada(100),
      ada(90),
      [pay(merchant(), ada(5)), pay(agent(), ada(9))],
      ada(5),
    ),
  )
}

test agent_may_add_its_own_funds() {
  check(
    [merchant()],
    spend_tx(
      ada(100),
      ada(90),
      [pay(merchant(), ada(12)), pay(agent(), ada(2))],
      ada(5),
    ),
  )
}

test rejects_token_leak() fail {
  // The ADA is covered but a token leaves to the agent.
  let token = assets.from_asset(test_token_policy, "USDM", 10)
  check(
    [merchant()],
    spend_tx(
      assets.merge(ada(100), token),
      ada(90),
      [pay(merchant(), ada(10)), pay(agent(), assets.merge(ada(4), token))],
      ada(5),
    ),
  )
}

test pays_token_to_merchant() {
  let token = assets.from_asset(test_token_policy, "USDM", 10)
  check(
    [merchant()],
    spend_tx(
      assets.merge(ada(100), token),
      ada(100),
      [pay(merchant(), assets.merge(ada(2), token)), pay(agent(), ada(3))],
      ada(5),
    ),
  )
}

test rejects_second_wallet_input() fail {
  // A5: double satisfaction. Another script-locked wallet in the same tx could
  // claim the same merchant output.
  let tx = honest_payment()
  let other = input(
    2,
    Output {
      address: address.from_script(other_wallet_hash),
      value: ada(50),
      datum: NoDatum,
      reference_script: None,
    },
  )
  check([merchant()], Transaction { ..tx, inputs: [other, ..tx.inputs] })
}

test rejects_treasury_donation() fail {
  // A19: value leaving through the balance.
  check(
    [merchant()],
    Transaction { ..honest_payment(), treasury_donation: Some(1_000_000) },
  )
}

test rejects_proposal_deposit_leak() fail {
  check(
    [merchant()],
    Transaction {
      ..honest_payment(),
      proposal_procedures: [
        ProposalProcedure {
          deposit: 100_000_000,
          return_address: VerificationKey(attacker_key),
          governance_action: NicePoll,
        },
      ],
    },
  )
}

test rejects_cert_deposit_leak() fail {
  check(
    [merchant()],
    Transaction {
      ..honest_payment(),
      certificates: [
        RegisterCredential {
          credential: VerificationKey(attacker_key),
          deposit: Never,
        },
      ],
    },
  )
}

test payment_with_datum_does_not_count() fail {
  // F4: a script merchant paid with a datum naming the attacker.
  let attacker_datum: Data = attacker_key
  check(
    [merchant()],
    spend_tx(
      ada(100),
      ada(90),
      [
        Output {
          ..pay(merchant(), ada(10)),
          datum: InlineDatum(attacker_datum),
        },
        pay(agent(), ada(4)),
      ],
      ada(5),
    ),
  )
}

test wallet_address_never_counts_as_merchant() fail {
  check(
    [wallet_address()],
    spend_tx(ada(100), ada(90), [pay(agent(), ada(14))], ada(5)),
  )
}

test frozen_wallet_rejects_any_payment() fail {
  check([], honest_payment())
}

test rejects_rewritten_merchant_list() fail {
  // The agent cannot add itself to the list during a spend.
  let tx = honest_payment()
  let before: Data = [merchant()]
  let after: Data = [merchant(), agent()]
  merchant_only.withdraw(
    testkit.wallet(),
    testkit.wallet_token_name,
    0,
    stateless(),
    Script(rule_hash),
    Transaction {
      ..tx,
      inputs: [
        input(
          0,
          wallet_output(ada(100), wallet_datum([Pair(rule_hash, before)])),
        ),
        ..list.drop(tx.inputs, 1)
      ],
      outputs: [
        wallet_output(ada(90), wallet_datum([Pair(rule_hash, after)])),
        ..list.drop(tx.outputs, 1)
      ],
    },
  )
}

test publish_accepts_a_merchant_list() {
  let list_data: Data = [merchant()]
  merchant_only.publish(
    testkit.wallet(),
    testkit.wallet_token_name,
    0,
    stateless(),
    RegisterCredential { credential: Script(rule_hash), deposit: Never },
    Transaction {
      ..placeholder,
      outputs: [
        wallet_output(ada(5), wallet_datum([Pair(rule_hash, list_data)])),
      ],
    },
  )
}

test publish_rejects_unregister_while_listed() fail {
  merchant_only.publish(
    testkit.wallet(),
    testkit.wallet_token_name,
    0,
    stateless(),
    UnregisterCredential { credential: Script(rule_hash), refund: Never },
    honest_payment(),
  )
}

/// Property (A1, A2, A7): for any split of a payment between the merchant and
/// the agent, the rule accepts exactly when the merchant gets all of it.
test prop_accepts_iff_merchant_covers_loss(
  split via fuzz.both(fuzz.int_between(1, 50), fuzz.int_between(0, 50)),
) {
  let (lost, to_merchant) = split
  let tx = spend_tx(
    ada(100),
    ada(100 - lost),
    [
      pay(merchant(), ada(to_merchant)),
      pay(agent(), ada(5 + lost - to_merchant)),
    ],
    ada(5),
  )
  merchants_cover_outflow(
    tx,
    testkit.wallet(),
    testkit.wallet_token_name,
    [merchant()],
  ) == ( to_merchant >= lost )
}
