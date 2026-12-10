//// `leash_admin`: the `admin` credential of a Leash smart wallet (withdraw-0).
////
//// The contracts-library smart wallet asks its `admin` to authorize creating the
//// wallet, `UpdatePermissions` and `Close`. Here the admin is this script
//// instead of a key, so every admin action also has to respect the factory
//// limits stored in `leash_limits`:
////
//// - the owners (M of N) sign; the agent's key alone never can;
//// - the wallet always carries at least one spending cap from the menu, so the
////   most it can lose per period is the largest cap (the ceiling);
//// - a cap that already spent in the current period cannot be removed, so
////   swapping caps never resets the period's budget;
//// - closing sends everything to the recovery address.
////
//// See `spec/leash.md` §4b.

use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use cardano/address.{Credential, Script}
use cardano/assets.{PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{InlineDatum, Output, Transaction, placeholder}
use contracts_library/smart_wallet/checks.{members_signed}
use contracts_library/smart_wallet/types.{WalletDatum}
use contracts_library/smart_wallet/withdrawal_scripts/hidden_outflow_logic.{
  no_hidden_outflows,
}
use contracts_library/smart_wallet/withdrawal_scripts/lovelace_spending_period_limit_logic.{
  SpendingPeriodState,
}
use contracts_library/withdraw_zero
use leash/flow
use leash/limits.{LeashLimits, limits_token_name}
use leash/testkit.{
  ada, agent_key, attacker_key, cap_big, cap_off_menu, cap_small, cap_state,
  input, key_address, limits_input, merchant_rule, owner_key, pay, recovery,
  second_owner_key, stateless, test_limits, update_tx, wallet_datum, wallet_hash,
  wallet_output, wallet_token_name,
}

validator leash_admin(limits_policy: PolicyId) {
  publish(_redeemer: Data, certificate: Certificate, _self: Transaction) {
    withdraw_zero.accept_registration(certificate)
  }

  withdraw(_redeemer: Data, _account: Credential, self: Transaction) {
    authorize(self, read_limits(self, limits_policy))
  }

  else(_) {
    fail
  }
}

/// The admin decision, exposed for tests.
pub fn authorize(self: Transaction, limits: LeashLimits) -> Bool {
  let wallet = Script(limits.wallet_policy)
  let minted = assets.quantity_of(
    self.mint,
    limits.wallet_policy,
    limits.wallet_token_name,
  )
  and {
    members_signed(limits.owners, limits.threshold, self.extra_signatories),
    if minted == -1 {
      closes_to_recovery(self, wallet, limits)
    } else if minted == 1 {
      // Creating the wallet: it starts with a cap from the menu.
      expect Some(new_datum) = find_wallet_datum(self.outputs, wallet, limits)
      has_menu_cap(new_datum, limits.cap_menu) && has_required(
        new_datum,
        limits,
      )
    } else {
      // UpdatePermissions on an existing wallet.
      expect minted == 0
      expect Some(old_datum) = find_wallet_datum(
        list.map(self.inputs, fn(i) { i.output }),
        wallet,
        limits,
      )
      expect Some(new_datum) = find_wallet_datum(self.outputs, wallet, limits)
      and {
        has_menu_cap(new_datum, limits.cap_menu),
        has_required(new_datum, limits),
        removed_caps_idle(self, old_datum, new_datum, limits.cap_menu),
      }
    },
  }
}

/// Close: whatever the wallet held (minus its burned NFT) reaches the recovery
/// address, nothing leaves through the balance, and no other script input can
/// share the recovery outputs.
fn closes_to_recovery(
  self: Transaction,
  wallet: Credential,
  limits: LeashLimits,
) -> Bool {
  let owed = flow.wallet_outflow(self, wallet, limits.wallet_token_name)
    |> assets.add(limits.wallet_policy, limits.wallet_token_name, -1)
  and {
    no_hidden_outflows(self),
    flow.only_key_inputs_besides(self, wallet),
    flow.covers(flow.paid_to(self.outputs, wallet, [limits.recovery]), owed),
  }
}

/// At least one spender of the wallet is a cap from the menu.
fn has_menu_cap(datum: WalletDatum, menu: List<ScriptHash>) -> Bool {
  list.any(pairs.keys(datum.spenders), fn(hash) { list.has(menu, hash) })
}

/// Every required rule is in the wallet (spenders or depositors), and every
/// rule in the wallet comes from the factory menus.
fn has_required(datum: WalletDatum, limits: LeashLimits) -> Bool {
  let keys = list.concat(
    pairs.keys(datum.spenders),
    pairs.keys(datum.depositors),
  )
  and {
    list.all(limits.required_rules, fn(hash) { list.has(keys, hash) }),
    list.all(
      keys,
      fn(hash) {
        list.has(limits.cap_menu, hash) || list.has(limits.rule_menu, hash) || list.has(
          limits.required_rules,
          hash,
        )
      },
    ),
  }
}

/// Every menu cap removed by this update has not spent anything in the current
/// period: either its accumulator is zero or its period already ended before
/// the transaction's lower validity bound.
fn removed_caps_idle(
  self: Transaction,
  old_datum: WalletDatum,
  new_datum: WalletDatum,
  menu: List<ScriptHash>,
) -> Bool {
  let new_keys = pairs.keys(new_datum.spenders)
  list.all(
    old_datum.spenders,
    fn(entry) {
      let Pair(hash, data) = entry
      if list.has(menu, hash) && !list.has(new_keys, hash) {
        expect state: SpendingPeriodState = data
        state.acc_spend == 0 || {
          expect Finite(lower) = self.validity_range.lower_bound.bound_type
          state.period <= lower
        }
      } else {
        True
      }
    },
  )
}

/// The datum of the NFT-bearing wallet UTxO among `outputs`, if any.
fn find_wallet_datum(
  outputs: List<Output>,
  wallet: Credential,
  limits: LeashLimits,
) -> Option<WalletDatum> {
  when
    list.find(
      outputs,
      fn(output) {
        output.address.payment_credential == wallet && assets.has_nft(
          output.value,
          limits.wallet_policy,
          limits.wallet_token_name,
        )
      },
    )
  is {
    Some(output) -> {
      expect InlineDatum(raw) = output.datum
      expect datum: WalletDatum = raw
      Some(datum)
    }
    None -> None
  }
}

/// The factory limits, from the reference input that holds the limits NFT at
/// the `leash_limits` script address.
pub fn read_limits(self: Transaction, limits_policy: PolicyId) -> LeashLimits {
  expect Some(input) = list.find(
    self.reference_inputs,
    fn(input) {
      input.output.address.payment_credential == Script(limits_policy) && assets.has_nft(
        input.output.value,
        limits_policy,
        limits_token_name,
      )
    },
  )
  expect InlineDatum(raw) = input.output.datum
  expect limits: LeashLimits = raw
  limits
}

// --------------------------------- TESTS --------------------------------------
// Attack numbers match spec/leash.md §7.

const day = 86_400_000

const now = 1_765_000_000_000

/// End of the period that contains `now`.
fn period_end() -> Int {
  ( now / day + 1 ) * day
}

fn run(tx: Transaction) -> Bool {
  leash_admin.withdraw(
    testkit.limits_policy,
    stateless(),
    Script(testkit.limits_policy),
    tx,
  )
}

fn base() -> Pairs<ScriptHash, Data> {
  [Pair(cap_big, cap_state(period_end(), 0)), Pair(merchant_rule, stateless())]
}

test owner_can_tighten() {
  // Add the small cap next to the big one: immediate.
  run(
    update_tx(
      base(),
      [Pair(cap_small, cap_state(0, 0)), ..base()],
      [owner_key],
      now,
    ),
  )
}

test owner_can_loosen_within_menu() {
  // Drop the merchant rule (loosening) while keeping a menu cap.
  run(
    update_tx(
      base(),
      [Pair(cap_big, cap_state(period_end(), 0))],
      [owner_key],
      now,
    ),
  )
}

test agent_cannot_update_permissions() fail {
  // A12 / A23: the agent's key alone never authorizes a change.
  run(update_tx(base(), base(), [agent_key], now))
}

test non_owner_cannot_update() fail {
  // A11.
  run(update_tx(base(), base(), [attacker_key], now))
}

test cannot_remove_every_cap() fail {
  // A13: the wallet always keeps a cap from the menu.
  run(update_tx(base(), [Pair(merchant_rule, stateless())], [owner_key], now))
}

test cap_not_in_menu_rejected() fail {
  // A17: swap the menu cap for one outside the menu (e.g. 1000 tADA/day).
  run(
    update_tx(
      base(),
      [Pair(cap_off_menu, cap_state(0, 0)), Pair(merchant_rule, stateless())],
      [owner_key],
      now,
    ),
  )
}

test swap_cap_after_spending_rejected() fail {
  // The cap spent 30 tADA in the current period; swapping it would reset the
  // budget, so it cannot be removed until the period ends.
  let old = [
    Pair(cap_big, cap_state(period_end(), 30_000_000)),
    Pair(merchant_rule, stateless()),
  ]
  run(
    update_tx(
      old,
      [Pair(cap_small, cap_state(0, 0)), Pair(merchant_rule, stateless())],
      [owner_key],
      now,
    ),
  )
}

test swap_cap_after_period_ends_ok() {
  let old = [
    Pair(cap_big, cap_state(period_end(), 30_000_000)),
    Pair(merchant_rule, stateless()),
  ]
  run(
    update_tx(
      old,
      [Pair(cap_small, cap_state(0, 0)), Pair(merchant_rule, stateless())],
      [owner_key],
      period_end(),
    ),
  )
}

test swap_unused_cap_ok() {
  run(
    update_tx(
      base(),
      [Pair(cap_small, cap_state(0, 0)), Pair(merchant_rule, stateless())],
      [owner_key],
      now,
    ),
  )
}

test rejects_missing_limits() fail {
  // A6-style: without the real limits reference input nothing is authorized.
  run(
    Transaction {
      ..update_tx(base(), base(), [owner_key], now),
      reference_inputs: [],
    },
  )
}

test rejects_limits_at_wrong_address() fail {
  let fake = limits_input(test_limits())
  run(
    Transaction {
      ..update_tx(base(), base(), [owner_key], now),
      reference_inputs: [
        input(7, Output { ..fake.output, address: key_address(attacker_key) }),
      ],
    },
  )
}

test multisig_owners_need_threshold() fail {
  let two_of_two = LeashLimits {
    ..test_limits(),
    owners: [owner_key, second_owner_key],
    threshold: 2,
  }
  run(
    Transaction {
      ..update_tx(base(), base(), [owner_key], now),
      reference_inputs: [limits_input(two_of_two)],
    },
  )
}

fn close_tx(payouts: List<Output>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      input(0, wallet_output(ada(100), wallet_datum(base()))),
      input(1, pay(key_address(owner_key), ada(5))),
    ],
    reference_inputs: [limits_input(test_limits())],
    outputs: payouts,
    mint: assets.from_asset(wallet_hash, wallet_token_name, -1),
    extra_signatories: [owner_key],
  }
}

test owner_close_goes_to_recovery() {
  run(
    close_tx([pay(recovery(), ada(100)), pay(key_address(owner_key), ada(4))]),
  )
}

test close_to_other_address_rejected() fail {
  // A14: a stolen owner key tries to close and take everything.
  run(
    close_tx(
      [
        pay(key_address(attacker_key), ada(100)),
        pay(key_address(owner_key), ada(4)),
      ],
    ),
  )
}

test close_short_to_recovery_rejected() fail {
  run(
    close_tx(
      [
        pay(recovery(), ada(60)),
        pay(key_address(attacker_key), ada(40)),
        pay(key_address(owner_key), ada(4)),
      ],
    ),
  )
}

test close_with_treasury_donation_rejected() fail {
  run(
    Transaction {
      ..close_tx([pay(recovery(), ada(100))]),
      treasury_donation: Some(4_000_000),
    },
  )
}

test cannot_remove_required_rule() fail {
  // The protocol fee rule is required by the factory limits.
  let with_fee = LeashLimits {
    ..test_limits(),
    required_rules: [merchant_rule],
  }
  run(
    Transaction {
      ..update_tx(
        base(),
        [Pair(cap_big, cap_state(period_end(), 0))],
        [owner_key],
        now,
      ),
      reference_inputs: [limits_input(with_fee)],
    },
  )
}

test cannot_add_a_rule_outside_the_menu() fail {
  // F2: a stolen owner key adds a rule that never lets anything through and
  // refuses to be unregistered: the wallet would be locked forever.
  let brick: ScriptHash = #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"
  run(update_tx(base(), [Pair(brick, stateless()), ..base()], [owner_key], now))
}

test cannot_add_an_unknown_depositor() fail {
  let brick: ScriptHash = #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"
  let old = wallet_datum(base())
  let new = WalletDatum { ..old, depositors: [Pair(brick, stateless())] }
  let tx = update_tx(base(), base(), [owner_key], now)
  run(Transaction { ..tx, outputs: [wallet_output(ada(100), new)] })
}

test create_with_menu_cap_ok() {
  run(
    Transaction {
      ..placeholder,
      inputs: [input(1, pay(key_address(owner_key), ada(200)))],
      reference_inputs: [limits_input(test_limits())],
      outputs: [wallet_output(ada(100), wallet_datum(base()))],
      mint: assets.from_asset(wallet_hash, wallet_token_name, 1),
      extra_signatories: [owner_key],
    },
  )
}

test create_without_cap_rejected() fail {
  run(
    Transaction {
      ..placeholder,
      inputs: [input(1, pay(key_address(owner_key), ada(200)))],
      reference_inputs: [limits_input(test_limits())],
      outputs: [
        wallet_output(
          ada(100),
          wallet_datum([Pair(merchant_rule, stateless())]),
        ),
      ],
      mint: assets.from_asset(wallet_hash, wallet_token_name, 1),
      extra_signatories: [owner_key],
    },
  )
}
