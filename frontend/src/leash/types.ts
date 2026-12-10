// Interface contract with off-chain/src/leash/ (Juan). Mirrors the shared
// signatures exactly so swapping frontend/src/leash/mock.ts for the real
// package is a one-line import change — see mock.ts.
import type { IFetcher, ISubmitter, IEvaluator } from "@meshsdk/core";

export interface LeashDeployment {
  network: "preprod";
  walletAddress: string;
  walletPolicy: string;
  walletTokenName: string;
  settingsPolicy: string;
  settingsTokenName: string;
  limitsPolicy: string;
  recoveryAddress: string;
  capMenu: { lovelace: string; scriptHash: string }[];
  owners: string[];
  agentKeyHash: string;
}

export interface WalletState {
  lovelace: bigint;
  cap: { lovelace: bigint; spentThisPeriod: bigint; periodEnd: number } | null;
  merchants: string[];
  frozen: boolean;
  bigPaymentThreshold: bigint | null;
  agentFeeBalance: bigint;
}

export type LeashProvider = IFetcher & ISubmitter & IEvaluator;

export type RejectionClause =
  | "cap"
  | "merchant"
  | "self"
  | "frozen"
  | "approval"
  | "admin"
  | "unknown";

export interface ExplainedFailure {
  clause: RejectionClause;
  message: string;
}

export interface LeashApi {
  readWallet(
    provider: LeashProvider,
    deployment: LeashDeployment,
    agentAddress: string,
  ): Promise<WalletState>;

  buildPayTx(
    provider: LeashProvider,
    deployment: LeashDeployment,
    args: { agentAddress: string; to: string; lovelace: bigint },
  ): Promise<string>;

  buildUpdateRulesTx(
    provider: LeashProvider,
    deployment: LeashDeployment,
    args: {
      ownerAddress: string;
      cap?: bigint;
      merchants?: string[];
      freeze?: boolean;
      bigPaymentThreshold?: bigint;
    },
  ): Promise<string>;

  buildCloseTx(
    provider: LeashProvider,
    deployment: LeashDeployment,
    args: { ownerAddress: string },
  ): Promise<string>;

  explainFailure(err: unknown): ExplainedFailure;
}
