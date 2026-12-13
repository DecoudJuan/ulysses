import { useCallback, useEffect, useRef, useState } from "react";
import { deserializeAddress, MeshWallet } from "@meshsdk/core";
import { getChainProvider } from "../ulysses/provider";

const STORAGE_KEY = "ulysses.agentMnemonic";

export type AgentKeyState =
  | { status: "loading" }
  | { status: "none" }
  | {
      status: "ready";
      wallet: MeshWallet;
      address: string;
      keyHash: string;
      lovelace: bigint;
      seededFromEnv: boolean;
    }
  | { status: "error"; message: string };

export async function loadWallet(
  mnemonic: string,
): Promise<{ wallet: MeshWallet; address: string; keyHash: string; lovelace: bigint }> {
  const provider = getChainProvider();
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: mnemonic.trim().split(/\s+/) },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const keyHash = deserializeAddress(address).pubKeyHash;
  const lovelace = BigInt(await wallet.getLovelace());
  return { wallet, address, keyHash, lovelace };
}

export function useAgentKey() {
  const [state, setState] = useState<AgentKeyState>({ status: "loading" });

  // Re-reads only the balance (each payment spends fees from the key): the
  // same wallet object stays, so nothing keyed on it restarts. A failed read
  // keeps the last balance instead of turning the key into an error.
  const walletRef = useRef<MeshWallet | null>(null);
  const readyWallet = state.status === "ready" ? state.wallet : null;
  useEffect(() => {
    walletRef.current = readyWallet;
  }, [readyWallet]);
  const refreshBalance = useCallback(async () => {
    const wallet = walletRef.current;
    if (!wallet) return;
    try {
      const lovelace = BigInt(await wallet.getLovelace());
      setState((prev) => (prev.status === "ready" && prev.wallet === wallet ? { ...prev, lovelace } : prev));
    } catch {
      // keep the last known balance
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      let stored: string | null = null;
      try {
        stored = localStorage.getItem(STORAGE_KEY);
      } catch {
        // Site data blocked: only the deployment's seed (below) can load.
      }
      let seededFromEnv = false;

      // Dev/demo convenience only: a mnemonic placed in .env.local (never
      // VITE_-bundled wholesale — only this one var is exposed, see
      // vite.config.ts's envPrefix) seeds localStorage on first run, so the
      // jury-facing demo doesn't need a manual setup step.
      if (!stored) {
        const envSeed = import.meta.env.AGENT_MNEMONIC;
        if (envSeed && envSeed.trim().length > 0) {
          stored = envSeed;
          try {
            localStorage.setItem(STORAGE_KEY, envSeed);
          } catch {
            // not kept: seeded again on the next load
          }
          seededFromEnv = true;
        }
      }

      if (!stored) {
        if (!cancelled) setState({ status: "none" });
        return;
      }

      try {
        const { wallet, address, keyHash, lovelace } = await loadWallet(stored);
        if (!cancelled) setState({ status: "ready", wallet, address, keyHash, lovelace, seededFromEnv });
      } catch (err) {
        if (!cancelled) {
          setState({
            status: "error",
            message: err instanceof Error ? err.message : "No se pudo cargar la llave del agente.",
          });
        }
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  const clearKey = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setState({ status: "none" });
  }, []);

  const importMnemonic = useCallback(async (mnemonic: string) => {
    setState({ status: "loading" });
    try {
      const { wallet, address, keyHash, lovelace } = await loadWallet(mnemonic);
      localStorage.setItem(STORAGE_KEY, mnemonic.trim());
      setState({ status: "ready", wallet, address, keyHash, lovelace, seededFromEnv: false });
    } catch (err) {
      setState({
        status: "error",
        message: err instanceof Error ? err.message : "Esa frase semilla no es válida.",
      });
    }
  }, []);

  const generateKey = useCallback(async () => {
    const words = MeshWallet.brew() as string[];
    await importMnemonic(words.join(" "));
  }, [importMnemonic]);

  return { state, clearKey, importMnemonic, generateKey, refreshBalance };
}
