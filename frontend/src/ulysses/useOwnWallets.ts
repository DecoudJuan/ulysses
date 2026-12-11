import { useCallback, useEffect, useState } from "react";
import { deserializeAddress } from "@meshsdk/core";
import type { DeploymentRecord } from "./deployment";
import { getChainProvider } from "./provider";
import { ownVerifiedWallets } from "./registry";

export type OwnWalletsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; wallets: DeploymentRecord[] }
  | { status: "error" };

/** The connected Lace's payment key hash, or null. */
export function keyHashOf(address: string | null): string | null {
  if (!address) return null;
  try {
    return deserializeAddress(address).pubKeyHash || null;
  } catch {
    return null;
  }
}

/** The wallets the connected Lace owns, from the registry and checked on chain. */
export function useOwnWallets(laceAddress: string | null) {
  const ownerKeyHash = keyHashOf(laceAddress);
  const [state, setState] = useState<OwnWalletsState>({ status: "idle" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!ownerKeyHash) {
      setState({ status: "idle" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    ownVerifiedWallets(ownerKeyHash, getChainProvider())
      .then((wallets) => {
        if (!cancelled) setState({ status: "ready", wallets });
      })
      .catch((err) => {
        console.error("ulysses: could not read the wallet registry:", err);
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [ownerKeyHash, version]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  return { state, ownerKeyHash, refresh };
}
