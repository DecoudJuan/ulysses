import { useCallback, useEffect, useState } from "react";
import { BrowserWallet } from "@meshsdk/core";

export type LaceConnectionState =
  | { status: "idle" }
  | { status: "unavailable" }
  | { status: "connecting" }
  | { status: "wrong-network"; networkId: number }
  | { status: "error"; message: string }
  | { status: "connected"; address: string; lovelace: bigint; wallet: BrowserWallet };

const PREPROD_NETWORK_ID = 0;

export function useLaceWallet() {
  const [state, setState] = useState<LaceConnectionState>({ status: "idle" });

  useEffect(() => {
    const installed = BrowserWallet.getInstalledWallets().some(
      (w) => w.name.toLowerCase() === "lace",
    );
    if (!installed) setState({ status: "unavailable" });
  }, []);

  const connect = useCallback(async () => {
    setState({ status: "connecting" });
    try {
      const wallet = await BrowserWallet.enable("lace");
      const networkId = await wallet.getNetworkId();
      if (networkId !== PREPROD_NETWORK_ID) {
        setState({ status: "wrong-network", networkId });
        return;
      }
      const used = await wallet.getUsedAddresses();
      const address = used[0] ?? (await wallet.getUnusedAddresses())[0] ?? "";
      const lovelace = BigInt(await wallet.getLovelace());
      setState({ status: "connected", address, lovelace, wallet });
    } catch (err) {
      setState({
        status: "error",
        message: err instanceof Error ? err.message : "No se pudo conectar Lace.",
      });
    }
  }, []);

  const disconnect = useCallback(() => setState({ status: "idle" }), []);

  return { state, connect, disconnect };
}
