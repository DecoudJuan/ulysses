//// Ulysses: shared on-chain types.

use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}

/// Token name of the one NFT minted by `ulysses_limits`.
pub const limits_token_name: AssetName = "ulysses-limits"

/// The factory limits of one Ulysses wallet. They live in the datum of a UTxO that
/// can never be spent (`ulysses_limits`), so nobody can change them, not even the
/// owners. `ulysses_admin` reads them as a reference input.
pub type UlyssesLimits {
  /// Owner keys and how many of them must sign an admin action.
  owners: List<VerificationKeyHash>,
  threshold: Int,
  /// The smart wallet these limits protect (its policy is also its script hash).
  wallet_policy: PolicyId,
  wallet_token_name: AssetName,
  /// Hashes of the allowed spending-cap scripts (contracts-library
  /// `lovelace_spending_period_limit`, one per allowed `max_spend`). The wallet
  /// must always carry at least one of them, so the largest entry is the ceiling
  /// of what the wallet can lose per period.
  cap_menu: List<ScriptHash>,
  /// Rules the wallet must always carry (the protocol fee, the deposit rule),
  /// in either map. Nobody can remove them.
  required_rules: List<ScriptHash>,
  /// Every other rule an owner may add: the merchant list slots, the approval
  /// thresholds. Nothing outside the cap menu, this menu and the required rules
  /// can ever enter the wallet, so a stolen owner key cannot add a rule that
  /// refuses to be removed and lock the wallet for good.
  rule_menu: List<ScriptHash>,
  /// Where the funds go when the wallet is closed.
  recovery: Address,
  /// The rules the wallet's own members (the agent) may add without an owner:
  /// the merchant list slots, and only with an empty list, which freezes the
  /// wallet. A subset of `rule_menu`. Removing one is an owner action.
  freeze_rules: List<ScriptHash>,
  /// The contracts-library Settings that holds the wallet config (members and
  /// threshold), so `ulysses_admin` can tell who the agent is today.
  settings_policy: PolicyId,
  settings_token_name: AssetName,
}

/// Limits are usable: a valid M-of-N owner set and a non-empty, duplicate-free
/// cap menu.
pub fn limits_valid(limits: UlyssesLimits) -> Bool {
  let owners = list.unique(limits.owners)
  and {
    limits.threshold > 0,
    limits.threshold <= list.length(owners),
    !list.is_empty(limits.cap_menu),
    list.length(list.unique(limits.cap_menu)) == list.length(limits.cap_menu),
    // What the agent may add is something an owner may remove.
    list.all(
      limits.freeze_rules,
      fn(hash) {
        list.has(limits.rule_menu, hash) && !list.has(limits.cap_menu, hash)
      },
    ),
  }
}
