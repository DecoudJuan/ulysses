//// Leash: shared on-chain types.

use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}

/// Token name of the one NFT minted by `leash_limits`.
pub const limits_token_name: AssetName = "leash-limits"

/// The factory limits of one Leash wallet. They live in the datum of a UTxO that
/// can never be spent (`leash_limits`), so nobody can change them, not even the
/// owners. `leash_admin` reads them as a reference input.
pub type LeashLimits {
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
  /// Rules the wallet must always carry (e.g. the protocol fee). Nobody can
  /// remove them.
  required_rules: List<ScriptHash>,
  /// Where the funds go when the wallet is closed.
  recovery: Address,
}

/// Limits are usable: a valid M-of-N owner set and a non-empty, duplicate-free
/// cap menu.
pub fn limits_valid(limits: LeashLimits) -> Bool {
  let owners = list.unique(limits.owners)
  and {
    limits.threshold > 0,
    limits.threshold <= list.length(owners),
    !list.is_empty(limits.cap_menu),
    list.length(list.unique(limits.cap_menu)) == list.length(limits.cap_menu),
  }
}
