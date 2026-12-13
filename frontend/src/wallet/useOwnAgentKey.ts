import { useCallback, useEffect, useRef, useState } from "react";
import { readAgentKey, type UlyssesContext } from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import { loadWallet, type AgentKeyState } from "./useAgentKey";
import { AGENT_KEY_MAX_BYTES, agentKeyFileText, agentKeyStorageKey, checkAgentKeyFile, KEY_ERRORS, tooBig } from "./agentKeyFile";
import { storedAgentWords } from "./agentKeyStore";

/**
 * The agent key of an own wallet, kept in this browser (localStorage, per
 * wallet). It is only used when it is the agent the wallet's settings on chain
 * let pay; a key that is not is refused and never stored.
 */
export function useOwnAgentKey(record: DeploymentRecord | null, ctx: UlyssesContext | null) {
  const walletAddress = record ? String(record.scripts.walletAddress) : null;
  const [state, setState] = useState<AgentKeyState>({ status: "none" });
  const walletRef = useRef<AgentKeyState>(state);
  walletRef.current = state;

  // Who may pay, read from the chain. If the chain cannot be read, the record's
  // agent (checked against the chain when the wallet was opened) for a key
  // already stored; a new key waits until the chain answers.
  const allowed = useCallback(
    async (strict: boolean): Promise<string[] | null> => {
      if (!ctx || !record) return null;
      try {
        return (await readAgentKey(ctx)).current.members;
      } catch (err) {
        console.error("ulysses: could not read the agent key from the chain:", err);
        return strict ? null : [record.deployment.agentKeyHash];
      }
    },
    [ctx, record],
  );

  useEffect(() => {
    if (!walletAddress || !ctx) {
      setState({ status: "none" });
      return;
    }
    let words: string[] | null = null;
    try {
      words = storedAgentWords(localStorage, walletAddress);
    } catch {
      // Site data blocked: no key kept here.
    }
    if (!words) {
      setState({ status: "none" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    (async () => {
      const hashes = await allowed(false);
      const checked = await checkAgentKeyFile(words.join(" "), hashes ?? []);
      if (cancelled) return;
      if (!checked.ok) {
        // Rotated or revoked since: the stored key cannot pay any more.
        localStorage.removeItem(agentKeyStorageKey(walletAddress));
        setState({ status: "none" });
        return;
      }
      const loaded = await loadWallet(checked.words.join(" "));
      if (!cancelled) setState({ status: "ready", ...loaded, seededFromEnv: false });
    })().catch((err) => {
      console.error(err);
      if (!cancelled) setState({ status: "error", message: "No se pudo cargar la llave del agente. Recargá la página." });
    });
    return () => {
      cancelled = true;
    };
  }, [walletAddress, ctx, allowed]);

  /** Checks an agent.key file and, if it is this wallet's agent, keeps it. Returns the error to show, or null. */
  const importFile = useCallback(
    async (file: File): Promise<string | null> => {
      if (!walletAddress) return KEY_ERRORS.chain;
      if (file.size > AGENT_KEY_MAX_BYTES) return tooBig(file.size);
      const text = await file.text();
      const hashes = await allowed(true);
      if (!hashes) return KEY_ERRORS.chain;
      const checked = await checkAgentKeyFile(text, hashes);
      if (!checked.ok) return checked.error;
      try {
        const loaded = await loadWallet(checked.words.join(" "));
        localStorage.setItem(agentKeyStorageKey(walletAddress), checked.words.join(" "));
        setState({ status: "ready", ...loaded, seededFromEnv: false });
        return null;
      } catch (err) {
        console.error(err);
        return KEY_ERRORS.chain;
      }
    },
    [walletAddress, allowed],
  );

  const forget = useCallback(() => {
    if (walletAddress) localStorage.removeItem(agentKeyStorageKey(walletAddress));
    setState({ status: "none" });
  }, [walletAddress]);

  /** Downloads agent.key in the CLI's format, for Claude Desktop. */
  const exportFile = useCallback(() => {
    const words = walletAddress ? storedAgentWords(localStorage, walletAddress) : null;
    if (!words) return;
    const url = URL.createObjectURL(new Blob([agentKeyFileText(words)], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "agent.key";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }, [walletAddress]);

  const refreshBalance = useCallback(async () => {
    const s = walletRef.current;
    if (s.status !== "ready") return;
    try {
      const lovelace = BigInt(await s.wallet.getLovelace());
      setState((prev) => (prev.status === "ready" && prev.wallet === s.wallet ? { ...prev, lovelace } : prev));
    } catch {
      // keep the last known balance
    }
  }, []);

  return { state, importFile, forget, exportFile, refreshBalance };
}
