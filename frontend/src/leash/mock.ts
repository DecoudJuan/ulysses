// Stand-in for off-chain/src/leash/index.ts (Juan's package) until it ships.
// Same exported shape as LeashApi in ./types — swap the import in
// frontend/src/leash/index.ts for the real package and nothing else changes.
import type {
  LeashApi,
  LeashDeployment,
  LeashProvider,
  WalletState,
  ExplainedFailure,
} from "./types";
import { CLIMA_API_ADDRESS, DATOS_API_ADDRESS, GPU_API_ADDRESS } from "./demoServices";

export class LeashRejection extends Error {
  readonly clause: ExplainedFailure["clause"];

  constructor(clause: ExplainedFailure["clause"], message: string) {
    super(message);
    this.clause = clause;
    this.name = "LeashRejection";
  }
}

// In-memory simulated on-chain state, keyed by deployment.walletAddress, so
// the mock behaves consistently across repeated calls within a session.
const states = new Map<string, WalletState>();

function stateFor(deployment: LeashDeployment): WalletState {
  const existing = states.get(deployment.walletAddress);
  if (existing) return existing;
  const fresh: WalletState = {
    lovelace: 250_000_000n,
    cap: {
      lovelace: 10_000_000n,
      spentThisPeriod: 0n,
      periodEnd: nextUtcMidnight(),
    },
    merchants: [CLIMA_API_ADDRESS, DATOS_API_ADDRESS, GPU_API_ADDRESS],
    frozen: false,
    bigPaymentThreshold: 10_000_000n,
    agentFeeBalance: 38_000_000n,
  };
  states.set(deployment.walletAddress, fresh);
  return fresh;
}

function nextUtcMidnight(): number {
  const now = new Date();
  const next = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  );
  return next;
}

function rollCapIfExpired(state: WalletState): void {
  if (state.cap && Date.now() >= state.cap.periodEnd) {
    state.cap = {
      ...state.cap,
      spentThisPeriod: 0n,
      periodEnd: nextUtcMidnight(),
    };
  }
}

export const mockLeash: LeashApi = {
  async readWallet(_provider, deployment) {
    const state = stateFor(deployment);
    rollCapIfExpired(state);
    return { ...state, cap: state.cap ? { ...state.cap } : null };
  },

  async buildPayTx(_provider, deployment, { agentAddress, to, lovelace }) {
    const state = stateFor(deployment);
    rollCapIfExpired(state);

    if (state.frozen) {
      throw new LeashRejection("frozen", "La wallet está congelada.");
    }
    if (to === agentAddress || to === deployment.walletAddress) {
      throw new LeashRejection("self", "No se puede pagar a sí misma.");
    }
    if (!state.merchants.includes(to)) {
      throw new LeashRejection(
        "merchant",
        "Ese comercio no está en tu lista.",
      );
    }
    if (state.cap && state.cap.spentThisPeriod + lovelace > state.cap.lovelace) {
      throw new LeashRejection(
        "cap",
        "Ese pago supera lo que queda del tope de hoy.",
      );
    }
    if (lovelace > state.lovelace) {
      throw new LeashRejection("unknown", "La wallet no tiene ese saldo.");
    }

    // Simulated effect; a real submission is read back via readWallet once
    // the real off-chain module lands.
    if (state.cap) state.cap.spentThisPeriod += lovelace;
    state.lovelace -= lovelace;

    return fakeUnsignedTxCbor("pay", { to, lovelace: lovelace.toString() });
  },

  async buildUpdateRulesTx(
    _provider,
    deployment,
    { cap, merchants, freeze, bigPaymentThreshold },
  ) {
    const state = stateFor(deployment);
    if (cap !== undefined) {
      const menuHit = deployment.capMenu.some(
        (m) => BigInt(m.lovelace) === cap,
      );
      if (!menuHit) {
        throw new LeashRejection(
          "admin",
          "Ese tope no está en el menú permitido.",
        );
      }
      state.cap = {
        lovelace: cap,
        spentThisPeriod: state.cap?.spentThisPeriod ?? 0n,
        periodEnd: state.cap?.periodEnd ?? nextUtcMidnight(),
      };
    }
    if (merchants !== undefined) state.merchants = merchants;
    if (freeze !== undefined) state.frozen = freeze;
    if (bigPaymentThreshold !== undefined) {
      if (state.cap && bigPaymentThreshold >= state.cap.lovelace) {
        throw new LeashRejection(
          "admin",
          "El umbral de aprobación tiene que ser menor que el tope.",
        );
      }
      state.bigPaymentThreshold = bigPaymentThreshold;
    }
    return fakeUnsignedTxCbor("update-rules", {});
  },

  async buildCloseTx(_provider, deployment) {
    const state = stateFor(deployment);
    state.lovelace = 0n;
    return fakeUnsignedTxCbor("close", {});
  },

  explainFailure(err: unknown): ExplainedFailure {
    if (err instanceof LeashRejection) {
      return { clause: err.clause, message: err.message };
    }
    return {
      clause: "unknown",
      message: err instanceof Error ? err.message : "Error desconocido.",
    };
  },
};

// Not real CBOR: callers must check isMockTx() before handing this to a
// wallet's signTx, since there is nothing on-chain to sign or submit yet.
function fakeUnsignedTxCbor(kind: string, payload: Record<string, unknown>): string {
  return `mock:${JSON.stringify({ kind, payload, at: Date.now() })}`;
}

export function isMockTx(tx: string): boolean {
  return tx.startsWith("mock:");
}

export function _resetMockState(): void {
  states.clear();
}

export type { LeashApi, LeashDeployment, LeashProvider, WalletState, ExplainedFailure };
