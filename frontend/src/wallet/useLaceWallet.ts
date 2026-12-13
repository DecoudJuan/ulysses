import { useCallback, useEffect, useState } from "react";
import { BrowserWallet } from "@meshsdk/core";
import { classifyRaw, errorChainText } from "../lib/userMessage";

export type LaceConnectionState =
  | { status: "idle" }
  | { status: "unavailable" }
  | { status: "connecting" }
  | { status: "wrong-network"; networkId: number }
  | { status: "error"; message: string }
  | { status: "connected"; address: string; lovelace: bigint; wallet: BrowserWallet };

const PREPROD_NETWORK_ID = 0;
// Remembered after a successful connect, so a reload reconnects on its own.
const REMEMBER_KEY = "ulysses.lace.connected";

// localStorage throws when the browser blocks site data: the connection then
// is simply not remembered.
function remembered(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) === "1";
  } catch {
    return false;
  }
}
function remember(on: boolean): void {
  try {
    if (on) localStorage.setItem(REMEMBER_KEY, "1");
    else localStorage.removeItem(REMEMBER_KEY);
  } catch {
    // not remembered
  }
}

type Cip30 = { isEnabled?: () => Promise<boolean> };
function laceProvider(): Cip30 | undefined {
  return (window as unknown as { cardano?: Record<string, Cip30> }).cardano?.lace;
}

/** Lace injects window.cardano a moment after the page loads; wait for it briefly. */
async function waitForLace(ms = 8000): Promise<Cip30 | undefined> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const lace = laceProvider();
    if (lace) return lace;
    await new Promise((r) => setTimeout(r, 100));
  }
  return laceProvider();
}

export function useLaceWallet() {
  const [state, setState] = useState<LaceConnectionState>({ status: "idle" });

  // `auto`: the silent reconnect after a reload. A failure there leaves the
  // remembered connection alone (Lace may still be unlocking); only a manual
  // attempt that fails, or Desconectar, forgets it.
  const connect = useCallback(async (auto = false) => {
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
      remember(true);
    } catch (err) {
      if (auto) {
        setState({ status: "idle" });
        return;
      }
      remember(false);
      console.error(err);
      setState({
        status: "error",
        // Lace answers in English: Spanish for the tooltip, the original to the console.
        message:
          classifyRaw(errorChainText(err)) === "declined"
            ? "Cancelaste la conexión en Lace."
            : "No se pudo conectar Lace. Abrí la extensión y probá de nuevo.",
      });
    }
  }, []);

  // On load: no Lace at all → "unavailable"; Lace already authorised for this
  // site and connected before → reconnect without asking again.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (remembered()) setState({ status: "connecting" });
      const lace = await waitForLace();
      if (cancelled) return;
      if (!lace) {
        setState({ status: "unavailable" });
        return;
      }
      // Arriving from the landing with ?lace=1: connect right away (Lace asks
      // to authorise this site the first time).
      if (new URLSearchParams(location.search).get("lace") === "1") {
        history.replaceState(null, "", location.pathname);
        if (!cancelled) await connect();
        return;
      }
      if (!remembered()) return;
      // Already authorised for this site: enable() returns without a prompt.
      if (!cancelled) await connect(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [connect]);

  const disconnect = useCallback(() => {
    remember(false);
    setState({ status: "idle" });
  }, []);

  return { state, connect, disconnect };
}
