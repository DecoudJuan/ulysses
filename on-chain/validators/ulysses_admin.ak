//// `ulysses_admin`: the `admin` credential of a Ulysses smart wallet (withdraw-0).
////
//// The contracts-library smart wallet asks its `admin` to authorize creating the
//// wallet, `UpdatePermissions` and `Close`. Here the admin is this script
//// instead of a key, so every admin action also has to respect the factory
//// limits stored in `ulysses_limits`:
////
//// - the owners (M of N) sign; the agent's key alone never can;
//// - the wallet always carries at least one spending cap from the menu, so the
////   most it can lose per period is the largest cap (the ceiling);
//// - a cap that already spent in the current period cannot be removed, so
////   swapping caps never resets the period's budget;
//// - closing sends everything to the recovery address;
//// - the wallet's own members (the agent) may do exactly one thing without an
////   owner: freeze the wallet, by adding one empty merchant slot. They can
////   never remove a rule or change one, so they can only tighten.
////
//// See `spec/ulysses.md` §4b.

use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use cardano/address.{Address, Credential, Script}
use cardano/assets.{PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{InlineDatum, Output, Transaction, placeholder}
use contracts_library/smart_wallet/checks.{members_signed, signed_m_of_n}
use contracts_library/smart_wallet/types.{WalletDatum}
use contracts_library/smart_wallet/withdrawal_scripts/hidden_outflow_logic.{
  no_hidden_outflows,
}
use contracts_library/smart_wallet/withdrawal_scripts/lovelace_spending_period_limit_logic.{
  SpendingPeriodState,
}
use contracts_library/withdraw_zero
use ulysses/flow
use ulysses/limits.{UlyssesLimits, limits_token_name}
use ulysses/testkit.{
  ada, agent_key, approval_rule, attacker_key, cap_big, cap_off_menu, cap_small,
  cap_state, count_rule, expiry_slot, freeze_slot, hours_rule, other_expiry_slot, freeze_tx, input, key_address, limits_input, merchant,
  merchant_rule, no_merchants, owner_key, pay, recovery, second_owner_key,
  settings_input, settings_policy, stateless, test_limits, update_tx,
  wallet_datum, wallet_hash, wallet_output, wallet_token_name,
}

validator ulysses_admin(limits_policy: PolicyId) {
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
pub fn authorize(self: Transaction, limits: UlyssesLimits) -> Bool {
  let wallet = Script(limits.wallet_policy)
  let minted = assets.quantity_of(
    self.mint,
    limits.wallet_policy,
    limits.wallet_token_name,
  )
  or {
    owners_authorize(self, wallet, limits, minted),
    minted == 0 && members_freeze(self, wallet, limits),
  }
}

/// An owner action: create, update or close, within the factory limits.
fn owners_authorize(
  self: Transaction,
  wallet: Credential,
  limits: UlyssesLimits,
  minted: Int,
) -> Bool {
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

/// The one update that needs no owner: the wallet's members (the agent, read
/// from the wallet config Settings like on a spend) freeze the wallet. The new
/// datum is the old one, entry by entry and in the same order, plus exactly one
/// new spender: a merchant slot from `freeze_rules` with an empty list. Rules
/// compose with AND, so from then on nothing can leave. Nothing is removed or
/// rewritten, so no cap state is reset and nothing loosens; unfreezing removes a
/// rule, which only owners can do.
fn members_freeze(
  self: Transaction,
  wallet: Credential,
  limits: UlyssesLimits,
) -> Bool {
  expect Some(before) = find_wallet(
    list.map(self.inputs, fn(i) { i.output }),
    wallet,
    limits,
  )
  expect Some(after) = find_wallet(self.outputs, wallet, limits)
  let old_datum = wallet_datum_of(before)
  let new_datum = wallet_datum_of(after)
  let kept = list.length(old_datum.spenders)
  let nobody: List<Address> = []
  let frozen: Data = nobody
  and {
    signed_m_of_n(self, limits.settings_policy, limits.settings_token_name),
    // A freeze moves nothing: same address, same value, to the last lovelace.
    after.address == before.address,
    after.value == before.value,
    new_datum.depositors == old_datum.depositors,
    list.take(new_datum.spenders, kept) == old_datum.spenders,
    when list.drop(new_datum.spenders, kept) is {
      [Pair(hash, data)] -> and {
          list.has(limits.freeze_rules, hash),
          !list.has(pairs.keys(old_datum.spenders), hash),
          data == frozen,
        }
      _ -> False
    },
  }
}

/// Close: whatever the wallet held (minus its burned NFT) reaches the recovery
/// address, nothing leaves through the balance, and no other script input can
/// share the recovery outputs.
fn closes_to_recovery(
  self: Transaction,
  wallet: Credential,
  limits: UlyssesLimits,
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
fn has_required(datum: WalletDatum, limits: UlyssesLimits) -> Bool {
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

/// The NFT-bearing wallet UTxO among `outputs`, if any.
fn find_wallet(
  outputs: List<Output>,
  wallet: Credential,
  limits: UlyssesLimits,
) -> Option<Output> {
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
}

fn wallet_datum_of(output: Output) -> WalletDatum {
  expect InlineDatum(raw) = output.datum
  expect datum: WalletDatum = raw
  datum
}

/// The datum of the NFT-bearing wallet UTxO among `outputs`, if any.
fn find_wallet_datum(
  outputs: List<Output>,
  wallet: Credential,
  limits: UlyssesLimits,
) -> Option<WalletDatum> {
  when find_wallet(outputs, wallet, limits) is {
    Some(output) -> Some(wallet_datum_of(output))
    None -> None
  }
}

/// The factory limits, from the reference input that holds the limits NFT at
/// the `ulysses_limits` script address.
pub fn read_limits(self: Transaction, limits_policy: PolicyId) -> UlyssesLimits {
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
  expect limits: UlyssesLimits = raw
  limits
}

// --------------------------------- TESTS --------------------------------------
// Attack numbers match spec/ulysses.md §7.

const day = 86_400_000

const now = 1_765_000_000_000

/// End of the period that contains `now`.
fn period_end() -> Int {
  ( now / day + 1 ) * day
}

fn run(tx: Transaction) -> Bool {
  ulysses_admin.withdraw(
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
  let two_of_two = UlyssesLimits {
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
  let with_fee = UlyssesLimits {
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

// ------------------------------------------------ the agent freezes the wallet

fn frozen() -> Pairs<ScriptHash, Data> {
  list.concat(base(), [Pair(freeze_slot, no_merchants())])
}

test agent_can_freeze() {
  // The wallet's member adds one empty merchant slot, with no owner.
  run(freeze_tx(base(), frozen(), [agent_key]))
}

test freeze_needs_the_agent() fail {
  // A36: anybody else freezing the wallet would be a free denial of service.
  run(freeze_tx(base(), frozen(), [attacker_key]))
}

test revoked_agent_cannot_freeze() fail {
  // A36: the key the owner removed from the wallet config no longer counts.
  let tx = freeze_tx(base(), frozen(), [agent_key])
  run(
    Transaction {
      ..tx,
      reference_inputs: [
        limits_input(test_limits()),
        settings_input(settings_policy, [owner_key]),
      ],
    },
  )
}

test freeze_needs_the_real_settings() fail {
  // A37: a look-alike Settings UTxO under another policy names the attacker.
  let fake: ScriptHash = #"abababababababababababababababababababababababababababab"
  let tx = freeze_tx(base(), frozen(), [attacker_key])
  run(
    Transaction {
      ..tx,
      reference_inputs: [
        limits_input(test_limits()),
        settings_input(fake, [attacker_key]),
      ],
    },
  )
}

test agent_cannot_unfreeze() fail {
  // A38: removing the freeze is loosening; only owners can.
  run(freeze_tx(frozen(), base(), [agent_key]))
}

test agent_cannot_remove_a_rule_while_freezing() fail {
  // A38: drop the merchant list and add the freeze slot in one update.
  run(
    freeze_tx(
      base(),
      [
        Pair(cap_big, cap_state(period_end(), 0)),
        Pair(freeze_slot, no_merchants()),
      ],
      [agent_key],
    ),
  )
}

test agent_cannot_reset_the_cap_while_freezing() fail {
  // A39: the cap spent 30 tADA; the freeze must carry that state untouched.
  let old = [
    Pair(cap_big, cap_state(period_end(), 30_000_000)),
    Pair(merchant_rule, stateless()),
  ]
  run(
    freeze_tx(
      old,
      [
        Pair(cap_big, cap_state(period_end(), 0)),
        Pair(merchant_rule, stateless()),
        Pair(freeze_slot, no_merchants()),
      ],
      [agent_key],
    ),
  )
}

test agent_cannot_add_merchants() fail {
  // A40: the added slot must be empty, or the agent would write its own list.
  let own_list: Data = [merchant()]
  run(
    freeze_tx(
      base(),
      list.concat(base(), [Pair(freeze_slot, own_list)]),
      [agent_key],
    ),
  )
}

test agent_cannot_add_another_rule() fail {
  // A40: a menu rule that is not a merchant slot.
  run(
    freeze_tx(
      base(),
      list.concat(base(), [Pair(approval_rule, no_merchants())]),
      [agent_key],
    ),
  )
}

test agent_cannot_add_a_cap() fail {
  // A40: a cap with a made-up state could never be removed by the owner.
  run(
    freeze_tx(
      base(),
      list.concat(base(), [Pair(cap_small, no_merchants())]),
      [agent_key],
    ),
  )
}

test agent_cannot_add_two_rules() fail {
  let extra: ScriptHash = #"d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4"
  let limits = UlyssesLimits {
    ..test_limits(),
    rule_menu: [merchant_rule, freeze_slot, extra],
    freeze_rules: [merchant_rule, freeze_slot, extra],
  }
  let tx = freeze_tx(
    base(),
    list.concat(frozen(), [Pair(extra, no_merchants())]),
    [agent_key],
  )
  run(
    Transaction {
      ..tx,
      reference_inputs: [
        limits_input(limits),
        settings_input(settings_policy, [agent_key]),
      ],
    },
  )
}

test agent_cannot_repeat_a_slot() fail {
  // A41: a second entry for a slot the wallet already carries.
  run(
    freeze_tx(
      base(),
      list.concat(base(), [Pair(merchant_rule, no_merchants())]),
      [agent_key],
    ),
  )
}

test agent_cannot_touch_depositors() fail {
  let brick: ScriptHash = #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"
  let tx = freeze_tx(base(), frozen(), [agent_key])
  let new = WalletDatum {
    ..wallet_datum(frozen()),
    depositors: [Pair(brick, stateless())],
  }
  run(Transaction { ..tx, outputs: [wallet_output(ada(100), new)] })
}

test agent_cannot_close() fail {
  // A12: the freeze path never applies when the wallet NFT is burned.
  let tx = close_tx([pay(recovery(), ada(100))])
  run(
    Transaction {
      ..tx,
      reference_inputs: [
        limits_input(test_limits()),
        settings_input(settings_policy, [agent_key]),
      ],
      extra_signatories: [agent_key],
    },
  )
}

test agent_cannot_update_without_adding() fail {
  // A42: an update that changes nothing would let a stolen agent key respend
  // the wallet UTxO every block and outrun the owner's close.
  run(freeze_tx(base(), base(), [agent_key]))
}

test agent_cannot_create() fail {
  // A12: the freeze path never applies when the wallet NFT is minted.
  let tx = freeze_tx(base(), frozen(), [agent_key])
  run(
    Transaction {
      ..tx,
      mint: assets.from_asset(wallet_hash, wallet_token_name, 1),
    },
  )
}

test agent_cannot_take_value_while_freezing() fail {
  // A43: the freeze leaves the wallet with 40 tADA less.
  let tx = freeze_tx(base(), frozen(), [agent_key])
  run(
    Transaction {
      ..tx,
      outputs: [
        wallet_output(ada(60), wallet_datum(frozen())),
        pay(key_address(agent_key), ada(40)),
      ],
    },
  )
}

test owner_can_unfreeze() {
  run(update_tx(frozen(), base(), [owner_key], now))
}

// ------------------------------------- the hours, count and expiry clauses

fn expiry(ms: Int) -> Data {
  let data: Data = ms
  data
}

fn count_state(period: Int, count: Int) -> Data {
  let data: Data = [period, count]
  data
}

/// The wallet with every new clause on.
fn clauses() -> Pairs<ScriptHash, Data> {
  list.concat(
    base(),
    [
      Pair(hours_rule, stateless()),
      Pair(count_rule, count_state(period_end(), 2)),
      Pair(expiry_slot, expiry(now + day)),
    ],
  )
}

/// `clauses()` with the expiry moved to the other slot, with a later date.
fn moved_expiry() -> Pairs<ScriptHash, Data> {
  list.concat(
    list.take(clauses(), 4),
    [Pair(other_expiry_slot, expiry(now + 30 * day))],
  )
}

/// `clauses()` plus the freeze slot, with the new clauses replaced by `rest`.
fn frozen_with(rest: Pairs<ScriptHash, Data>) -> Pairs<ScriptHash, Data> {
  list.concat(base(), list.concat(rest, [Pair(freeze_slot, no_merchants())]))
}

test owner_can_add_the_new_clauses() {
  run(update_tx(base(), clauses(), [owner_key], now))
}

test owner_can_remove_the_new_clauses() {
  run(update_tx(clauses(), base(), [owner_key], now))
}

test owner_can_move_the_expiry_to_the_other_slot() {
  // A new date goes to the other instance; the old one leaves in the same update.
  run(update_tx(clauses(), moved_expiry(), [owner_key], now))
}

test agent_cannot_remove_the_new_clauses() fail {
  // A63: the agent key alone never removes a clause.
  run(update_tx(clauses(), base(), [agent_key], now))
}

test agent_cannot_move_the_expiry() fail {
  // A62 / A63: the agent swaps the expiry to the other slot with a later date.
  run(update_tx(clauses(), moved_expiry(), [agent_key], now))
}

test agent_cannot_drop_the_hours_while_freezing() fail {
  // A63: drop the hours window and add the freeze slot in one update.
  run(
    freeze_tx(
      clauses(),
      frozen_with(
        [
          Pair(count_rule, count_state(period_end(), 2)),
          Pair(expiry_slot, expiry(now + day)),
        ],
      ),
      [agent_key],
    ),
  )
}

test agent_cannot_push_the_expiry_while_freezing() fail {
  // A62: the freeze must carry the expiry date untouched.
  run(
    freeze_tx(
      clauses(),
      frozen_with(
        [
          Pair(hours_rule, stateless()),
          Pair(count_rule, count_state(period_end(), 2)),
          Pair(expiry_slot, expiry(now + 365 * day)),
        ],
      ),
      [agent_key],
    ),
  )
}

test agent_cannot_reset_the_count_while_freezing() fail {
  // A58: the freeze must carry the payment count untouched.
  run(
    freeze_tx(
      clauses(),
      frozen_with(
        [
          Pair(hours_rule, stateless()),
          Pair(count_rule, count_state(period_end(), 0)),
          Pair(expiry_slot, expiry(now + day)),
        ],
      ),
      [agent_key],
    ),
  )
}

test agent_can_freeze_with_the_new_clauses() {
  run(
    freeze_tx(
      clauses(),
      list.concat(clauses(), [Pair(freeze_slot, no_merchants())]),
      [agent_key],
    ),
  )
}

test agent_cannot_add_an_expiry_of_its_own() fail {
  // A63: an expiry slot is not a freeze rule, whatever its data.
  run(
    freeze_tx(
      base(),
      list.concat(base(), [Pair(other_expiry_slot, no_merchants())]),
      [agent_key],
    ),
  )
}
