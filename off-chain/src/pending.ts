/**
 * Big payments waiting for an owner, shared by the CLI and the MCP server. The
 * file holds signed transactions only (the agent's signature, missing the
 * owner's): no secrets.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import type { TxWallet } from "@meshsdk/core";

import { buildPay, type UlyssesContext, type Rule } from "./ulysses/index.js";

export const PENDING_FILE = "pending-approvals.json";
/** How long an approval request stays valid: enough for a human to look at it. */
export const APPROVAL_WINDOW_MS = 30 * 60_000;

export interface PendingApproval {
  id: string;
  to: string;
  lovelace: string;
  txHash: string;
  /** The transaction with the agent's signature, missing the owner's. */
  partialTx: string;
  requestedAt: string;
  approver: string;
}

export function loadPending(): PendingApproval[] {
  return existsSync(PENDING_FILE) ? (JSON.parse(readFileSync(PENDING_FILE, "utf8")) as PendingApproval[]) : [];
}

export function savePending(list: PendingApproval[]): void {
  writeFileSync(PENDING_FILE, JSON.stringify(list, null, 2) + "\n");
}

/** Build and sign (as the agent) a big payment, and queue it for an owner. */
export async function requestApproval(
  ctx: UlyssesContext,
  p: { agent: TxWallet; agentKeyHash: string; rules: Rule[]; to: string; lovelace: bigint },
): Promise<PendingApproval> {
  const approver = ctx.deployment.owners[0]!;
  const built = await buildPay(ctx, { ...p, extraSigners: [approver], validForMs: APPROVAL_WINDOW_MS });
  await built.sign();
  const request: PendingApproval = {
    id: built.txHash.slice(0, 8),
    to: p.to,
    lovelace: p.lovelace.toString(),
    txHash: built.txHash,
    partialTx: built.partialTx,
    requestedAt: new Date().toISOString(),
    approver,
  };
  savePending([...loadPending(), request]);
  return request;
}
