import { CachedFetcher, type MeshWallet } from "@meshsdk/core";
import {
  activeRules,
  buildPay,
  fetchPaid,
  UlyssesError,
  precheckPayment,
  queueClient,
  readWallet,
  x402Network,
  type PaymentRequirements,
  type UlyssesContext,
  type UlyssesFailure,
  type Rule,
  type WalletState,
} from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import { resolveService, SERVICE_PRICE_ADA } from "../ulysses/demoServices";
import { waitForTxConfirmation } from "../ulysses/waitForTx";
import { clauseLabel } from "../lib/clauses";
import { appendHistory, loadHistory, updateHistory } from "../lib/history";
import { getMerchantMeta } from "../lib/merchantMeta";
import { beginPay, checkPayGuard, endPay } from "./payGuard";

// Default is the demo's deployed Worker (see services/, docs/x402-cardano.md);
// VITE_SERVICES_URL points this at a local `just -f services/Justfile dev`
// instead, same override pattern as off-chain's ULYSSES_SERVICES_URL.
const DEFAULT_SERVICES_URL = "https://ulysses-services.decoudjuanmanuel1.workers.dev";

export function servicesBaseUrl(): string {
  const configured = (import.meta.env.VITE_SERVICES_URL ?? "").trim();
  return (configured || DEFAULT_SERVICES_URL).replace(/\/+$/, "");
}

export interface ToolCallLike {
  toolName: string;
  toolCallId: string;
  input: unknown;
}

export interface ToolExecutionContext {
  ulyssesCtx: UlyssesContext;
  record: DeploymentRecord;
  wallet: WalletState | null;
  agentWallet: MeshWallet;
  agentKeyHash: string;
  agentAddress: string;
  onWalletChange: (wallet: WalletState) => void;
  // Returns the queue entry's id, so the caller can later attach the built
  // tx (#34) or check whether it's still pending/was just resolved (#39.1).
  onApprovalNeeded: (request: { to: string; lovelace: bigint; toolCallId: string }) => string;
  onHistoryChange?: () => void;
  onClauseTriggered?: (clause: UlyssesFailure) => void;
  // #39.1: a payment to the same destination/amount is already pending the
  // owner's decision, or was resolved moments ago — don't build a second tx.
  isApprovalPendingOrRecent?: (to: string, lovelace: bigint) => boolean;
  // #34: attach the agent-signed tx (and the server queue's id, if posted)
  // to the pending-approval entry once it's built.
  updateApprovalTx?: (id: string, patch: { tx?: string; queueId?: string }) => void;
  // Drives the agent dot-matrix's "pagando" state — true for the span of a
  // real build+sign+submit, never set for a precheck-only rejection (no
  // payment was ever in flight for those).
  onPaymentPhaseChange?: (inFlight: boolean) => void;
  // Drives the dot-matrix's brief "feliz" state after a payment actually
  // goes through — called only on success, never on rejection (that's
  // onClauseTriggered's job).
  onPaymentSucceeded?: () => void;
}

export interface ToolExecutionResult {
  output?: unknown;
  errorText?: string;
}

function adaToLovelace(ada: number): bigint {
  return BigInt(Math.round(ada * 1_000_000));
}

// Every network round trip eats into the tx's ~1-minute validity window
// (readWallet's own walletUtxo + settings/publishedRules fetches), which
// matters more here than in a short Node script: the browser path adds an
// LLM round trip and an extra same-origin proxy hop on every chain read.
// activeRules(ctx) would re-fetch all of that from scratch; reusing a
// WalletState already read this turn skips it entirely when possible.
async function rulesFor(ctx: ToolExecutionContext): Promise<Rule[]> {
  if (ctx.wallet) {
    const missing = ctx.wallet.rules.filter((r) => r.rule === null);
    if (missing.length === 0) return ctx.wallet.rules.map((r) => r.rule!);
  }
  return activeRules(ctx.ulyssesCtx);
}

function resolveMerchant(input: string, record: DeploymentRecord, merchants: string[]): string | null {
  const trimmed = input.trim();
  if (merchants.includes(trimmed)) return trimmed;
  const byName = record.merchants[trimmed];
  if (byName && merchants.includes(byName)) return byName;
  // A merchant the owner added in Ajustes: matched by the name given there.
  const wanted = trimmed.toLowerCase();
  return merchants.find((m) => getMerchantMeta(m)?.name.toLowerCase() === wanted) ?? null;
}

function reject(
  ctx: ToolExecutionContext,
  clause: UlyssesFailure,
  to: string,
  lovelace: bigint,
  message: string,
): ToolExecutionResult {
  appendHistory({
    id: `rej-${Date.now().toString(16)}`,
    at: Date.now(),
    kind: "rejected",
    to,
    lovelace,
    clause,
    message,
  });
  ctx.onHistoryChange?.();
  ctx.onClauseTriggered?.(clause);
  return { errorText: `${clauseLabel(clause)}: ${message}` };
}

const PENDING_APPROVAL_MESSAGE = "Este pago supera el umbral de aprobación (§5). Le avisé al dueño; esperá su decisión.";

// Shared by the generic `pay` tool and the canned service tools below: an
// already-pending check (#39.1, don't retry while the owner is deciding or
// just decided), a precheck against the same rules the chain enforces (no
// network cost), then an owner-approval gate for amounts over the
// threshold, then the real build+sign+submit.
/**
 * Before building a payment: wait for the last one this browser sent, then
 * drop what the builders cached about the chain. Otherwise the next payment
 * can be built on inputs the last one (or a service, or the owner) already
 * spent, and the chain rejects it. The MCP server does the same (settle()).
 */
async function settleChain(ctx: ToolExecutionContext): Promise<void> {
  const pending = loadHistory().find(
    (e) => e.kind === "accepted" && e.confirmation === "sent" && Date.now() - e.at < 3 * 60_000,
  );
  if (pending && pending.kind === "accepted") {
    await waitForTxConfirmation(ctx.ulyssesCtx.provider, pending.txHash, 45_000).catch(() => false);
  }
  CachedFetcher.wrap(ctx.ulyssesCtx.provider).clearVolatile();
}

async function payWithGuards(
  to: string,
  lovelace: bigint,
  ctx: ToolExecutionContext,
  toolCallId: string,
): Promise<ToolExecutionResult> {
  const wallet = ctx.wallet ?? (await readWallet(ctx.ulyssesCtx));

  if (ctx.isApprovalPendingOrRecent?.(to, lovelace)) {
    return { output: { status: "pending_approval", message: PENDING_APPROVAL_MESSAGE } };
  }

  const guard = checkPayGuard(to, lovelace);
  if (!guard.ok) return { errorText: guard.reason };

  const reason = precheckPayment(wallet, { to, lovelace, agentAddress: ctx.agentAddress });
  if (reason === "approval") {
    return requestApproval(to, lovelace, ctx, toolCallId);
  }
  if (reason !== null) {
    return reject(ctx, reason, to, lovelace, CLAUSE_PRECHECK_MESSAGES[reason]);
  }

  await settleChain(ctx);
  return runPayment(to, lovelace, ctx);
}

// #34: build and agent-sign the big payment as soon as it's known to need
// the owner, not lazily when they click approve — that's what lets a
// standalone approval page (opened later, maybe elsewhere) show and sign a
// transaction that already exists, instead of asking the agent to build one
// on demand. Posted to the real queue when reachable; always kept in the
// in-tab queue too, so the inline approval card keeps working offline.
async function requestApproval(
  to: string,
  lovelace: bigint,
  ctx: ToolExecutionContext,
  toolCallId: string,
): Promise<ToolExecutionResult> {
  const id = ctx.onApprovalNeeded({ to, lovelace, toolCallId });
  try {
    const built = await buildBigPayment(ctx, { to, lovelace, ownerKeyHashes: ctx.record.deployment.owners });
    ctx.updateApprovalTx?.(id, { tx: built.partialTx });
    try {
      const walletAddress = ctx.record.scripts.walletAddress as string;
      const queued = await queueClient(servicesBaseUrl()).postRequest({
        wallet: walletAddress,
        tx: built.partialTx,
        note: `El agente pide pagar ${lovelace} lovelace a ${to}.`,
      });
      ctx.updateApprovalTx?.(id, { queueId: queued.id });
    } catch (err) {
      console.error("ulysses: could not post the approval request to the queue:", err);
    }
  } catch (err) {
    console.error("ulysses: could not build the pending big payment:", err);
  }
  return { output: { status: "pending_approval", message: PENDING_APPROVAL_MESSAGE } };
}

// clima-api and datos-api are real x402 endpoints on the deployed services
// Worker (see docs/x402-cardano.md): a GET quotes a price over HTTP 402,
// fetchPaid pays it under the same rules as any other payment (cap, merchant
// allowlist, self-payment, frozen — precheckPayment inside fetchPaid itself),
// and the Worker submits the signed tx and serves the data once it's in.
// gpu-api stays on payWithGuards below: it needs the owner's approval, which
// fetchPaid has no pause for (it's a one-shot build-sign-submit).
const X402_SERVICES = {
  clima: { path: "clima", merchant: "clima-api" },
  datos: { path: "datos", merchant: "datos-api" },
} as const;

const X402_REFUSAL_MESSAGES: Record<"price" | "offer" | "review", string> = {
  price: "El precio que pidió el servicio no es el esperado.",
  offer: "El servicio no ofreció una forma de pago que entendamos.",
  review: "El servicio pidió que se pague a una dirección que no es la suya.",
};

async function payServiceViaX402(
  key: keyof typeof X402_SERVICES,
  query: Record<string, string>,
  ctx: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  const { path, merchant } = X402_SERVICES[key];
  const merchantAddress = ctx.record.merchants[merchant];
  if (!merchantAddress) return { errorText: `${merchant} no está en este deployment.` };

  const qs = new URLSearchParams(query).toString();
  const url = `${servicesBaseUrl()}/x402/${path}${qs ? `?${qs}` : ""}`;

  ctx.onPaymentPhaseChange?.(true);
  let result;
  try {
    await settleChain(ctx);
    result = await fetchPaid(url, {
      ctx: ctx.ulyssesCtx,
      network: x402Network("preprod"),
      agent: ctx.agentWallet,
      agentKeyHash: ctx.agentKeyHash,
      maxLovelace: adaToLovelace(SERVICE_PRICE_ADA[key]),
      review: (offer: PaymentRequirements) =>
        offer.payTo === merchantAddress ? null : `${merchant} pidió que se pague a una dirección que no es la registrada.`,
    });
  } finally {
    ctx.onPaymentPhaseChange?.(false);
  }

  if (result.outcome === "refused") {
    const lovelace = result.offer ? BigInt(result.offer.amount) : 0n;
    const to = result.offer?.payTo ?? merchantAddress;
    if (result.reason === "price" || result.reason === "offer" || result.reason === "review") {
      return reject(ctx, "unknown", to, lovelace, `${X402_REFUSAL_MESSAGES[result.reason]} ${result.detail}`);
    }
    const why =
      result.reason === "unknown"
        ? `${CLAUSE_PRECHECK_MESSAGES.unknown} Detalle: ${result.detail}`
        : CLAUSE_PRECHECK_MESSAGES[result.reason];
    return reject(ctx, result.reason, to, lovelace, why);
  }

  // The service answered that the network refused the transaction (or never
  // got a usable one): nothing was charged, so this is a refusal, not a payment
  // to wait for. Waiting would hang the next payment on a tx that never lands.
  if (result.outcome === "unsettled" && /did not accept|readable Cardano|does not pay this service|used already/i.test(result.body)) {
    let why = result.body;
    try {
      const parsed = JSON.parse(result.body) as { error?: string };
      if (parsed.error) why = parsed.error;
    } catch {
      // plain text body
    }
    return reject(
      ctx,
      "unknown",
      result.payTo,
      result.lovelace,
      `La red no aceptó el pago y no se cobró nada. Probá de nuevo en unos segundos. Detalle: ${why.slice(0, 220)}`,
    );
  }

  if (result.outcome === "paid" || result.outcome === "unsettled") {
    appendHistory({
      id: result.txHash,
      at: Date.now(),
      kind: "accepted",
      to: result.payTo,
      lovelace: result.lovelace,
      txHash: result.txHash,
      confirmation: "sent",
    });
    ctx.onHistoryChange?.();
    trackConfirmation(ctx, result.txHash);
    ctx.onWalletChange(await readWallet(ctx.ulyssesCtx));
    if (result.outcome === "paid") ctx.onPaymentSucceeded?.();
  }

  if (result.outcome === "unsettled") {
    return {
      output: {
        status: "unsettled",
        txHash: result.txHash,
        message: `El pago a ${merchant} se envió pero el servicio no confirmó la entrega; puede haberse cobrado igual.`,
      },
    };
  }

  let data: unknown;
  try {
    data = JSON.parse(result.body);
  } catch {
    data = { raw: result.body };
  }

  return {
    output: {
      ...(result.outcome === "paid" ? { status: "sent", txHash: result.txHash } : {}),
      ...(typeof data === "object" && data !== null ? data : { raw: data }),
    },
  };
}

const CLAUSE_PRECHECK_MESSAGES: Record<UlyssesFailure, string> = {
  cap: "Ese pago supera lo que queda del tope de este período.",
  paymentCap: "Ese pago supera el tope por pago.",
  merchantCap: "Ese comercio ya cobró su tope de este período.",
  merchant: "Ese comercio no está en la lista de comercios permitidos.",
  self: "No se puede pagar a sí misma ni a la llave del agente.",
  frozen: "La wallet está congelada.",
  approval: "Este pago necesita la aprobación del dueño.",
  fee: "Falta la comisión del protocolo.",
  admin: "Los límites de fábrica rechazaron este cambio.",
  closed: "La wallet está cerrada.",
  unknown: "La wallet rechazó este pago.",
};

export async function executeUlyssesTool(
  call: ToolCallLike,
  ctx: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  switch (call.toolName) {
    case "get_balance": {
      const wallet = await readWallet(ctx.ulyssesCtx);
      ctx.onWalletChange(wallet);
      const agentFeeBalance = BigInt(await ctx.agentWallet.getLovelace());
      return {
        output: {
          lovelace: wallet.lovelace.toString(),
          capRemaining: wallet.cap ? (wallet.cap.lovelace - wallet.cap.spentThisPeriod).toString() : null,
          agentFeeBalance: agentFeeBalance.toString(),
        },
      };
    }

    case "get_rules": {
      const wallet = await readWallet(ctx.ulyssesCtx);
      ctx.onWalletChange(wallet);
      return {
        output: {
          cap: wallet.cap ? wallet.cap.lovelace.toString() : null,
          merchants: wallet.merchants.map((m) => {
            const own = wallet.merchantCaps.find((c) => c.merchant === m);
            return {
              name: getMerchantMeta(m)?.name ?? null,
              address: m,
              capPerPeriod: own ? own.lovelace.toString() : null,
            };
          }),
          frozen: wallet.frozen,
          bigPaymentThreshold: wallet.bigPaymentThreshold?.toString() ?? null,
          paymentCap: wallet.paymentCap?.toString() ?? null,
        },
      };
    }

    case "get_history": {
      const limit = (call.input as { limit?: number })?.limit ?? 10;
      const entries = loadHistory().slice(0, limit);
      return {
        output: entries.map((e) => ({
          kind: e.kind,
          to: e.to,
          lovelace: e.lovelace.toString(),
          at: new Date(e.at).toISOString(),
          ...(e.kind === "accepted" ? { txHash: e.txHash, confirmation: e.confirmation } : {}),
          ...(e.kind === "rejected" ? { clause: clauseLabel(e.clause), message: e.message } : {}),
        })),
      };
    }

    case "pay": {
      const input = call.input as { merchant: string; amountAda: number };
      const lovelace = adaToLovelace(input.amountAda);
      const wallet = ctx.wallet ?? (await readWallet(ctx.ulyssesCtx));

      const merchant = resolveMerchant(input.merchant, ctx.record, wallet.merchants);
      if (!merchant) {
        return reject(ctx, "merchant", input.merchant, lovelace, "Ese comercio no está en tu lista.");
      }

      return payWithGuards(merchant, lovelace, ctx, call.toolCallId);
    }

    // --- Simulated services from the pitch (D23 guards and §-rules apply
    // the same as any other payment; the model doesn't choose the address
    // or amount for these, only whether to use the service at all). ---

    case "check_weather": {
      const city = (call.input as { city?: string })?.city;
      return payServiceViaX402("clima", city ? { city } : {}, ctx);
    }

    case "fetch_data": {
      const pair = (call.input as { query?: string })?.query;
      return payServiceViaX402("datos", pair ? { pair } : {}, ctx);
    }

    case "use_gpu": {
      const service = resolveService(ctx.record, "gpu");
      if (!service) return { errorText: "gpu-api no está en este deployment." };
      return payWithGuards(service.address, adaToLovelace(service.priceAda), ctx, call.toolCallId);
    }

    default:
      return { errorText: `Tool desconocida: ${call.toolName}` };
  }
}

export async function runPayment(
  to: string,
  lovelace: bigint,
  ctx: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  beginPay(to, lovelace);
  ctx.onPaymentPhaseChange?.(true);
  try {
    const rules = await rulesFor(ctx);
    const built = await buildPay(ctx.ulyssesCtx, {
      agent: ctx.agentWallet,
      agentKeyHash: ctx.agentKeyHash,
      rules,
      to,
      lovelace,
    });
    await built.sign();
    await built.submit();

    appendHistory({
      id: built.txHash,
      at: Date.now(),
      kind: "accepted",
      to,
      lovelace,
      txHash: built.txHash,
      confirmation: "sent",
    });
    ctx.onHistoryChange?.();
    trackConfirmation(ctx, built.txHash);

    const wallet = await readWallet(ctx.ulyssesCtx, rules);
    ctx.onWalletChange(wallet);
    ctx.onPaymentSucceeded?.();
    return { output: { status: "sent", txHash: built.txHash } };
  } catch (err) {
    const clause = err instanceof UlyssesError ? err.reason : "unknown";
    const message = err instanceof UlyssesError ? err.message : err instanceof Error ? err.message : "Error desconocido.";
    appendHistory({
      id: `rej-${Date.now().toString(16)}`,
      at: Date.now(),
      kind: "rejected",
      to,
      lovelace,
      clause,
      message,
    });
    ctx.onClauseTriggered?.(clause);
    return { errorText: `${clauseLabel(clause)}: ${message}` };
  } finally {
    endPay();
    ctx.onPaymentPhaseChange?.(false);
    ctx.onHistoryChange?.();
  }
}

/**
 * Build, agent-sign and return a big payment pending the owner's
 * co-signature. Takes owner key hashes, not a connected wallet's address:
 * built as soon as approval is needed (#34), which may be before any owner
 * is connected in this tab at all.
 */
export async function buildBigPayment(
  ctx: ToolExecutionContext,
  p: { to: string; lovelace: bigint; ownerKeyHashes: string[] },
) {
  // Always fresh here, not rulesFor(ctx): rules may have changed in the time
  // between the agent proposing this and the owner clicking approve.
  const rules = await activeRules(ctx.ulyssesCtx);
  const built = await buildPay(ctx.ulyssesCtx, {
    agent: ctx.agentWallet,
    agentKeyHash: ctx.agentKeyHash,
    rules,
    to: p.to,
    lovelace: p.lovelace,
    extraSigners: p.ownerKeyHashes,
  });
  await built.sign();
  return built;
}

// Fire-and-forget: the tool call already returned "sent" to the model, this
// just upgrades the history entry to "confirmed"/"unconfirmed" once the
// chain settles it, same requirement as the owner-signed paths in App.tsx.
export function trackConfirmation(ctx: ToolExecutionContext, txHash: string): void {
  waitForTxConfirmation(ctx.ulyssesCtx.provider, txHash).then((confirmed) => {
    updateHistory(txHash, { confirmation: confirmed ? "confirmed" : "unconfirmed" });
    ctx.onHistoryChange?.();
  });
}

export { SERVICE_PRICE_ADA };
