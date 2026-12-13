import { CachedFetcher, type MeshWallet } from "@meshsdk/core";
import {
  activeRules,
  AddressProvenance,
  buildAgentFreeze,
  buildPay,
  fetchPaid,
  isAlreadyRegistered,
  MAX_CHAIN_DEPTH,
  PaymentChain,
  syncChain,
  UlyssesError,
  precheckPayment,
  quarantine,
  queueClient,
  readWallet,
  x402Network,
  type NoticeBody,
  type PaymentRequirements,
  type Taint,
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
import { clauseText, safeLang, userMessage, UserFacingError } from "../lib/userMessage";
import { txValidUntil } from "../lib/approvalExpiry";
import { beginPay, checkPayGuard, endPay, forgetPayAttempt } from "./payGuard";

// #38: addresses that first showed up inside a service's answer (vs. the
// owner/merchant list) — one instance per tab, long enough to outlive the
// chat turn that would act on an injected address.
const provenance = new AddressProvenance();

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
  onApprovalNeeded: (request: { to: string; lovelace: bigint; toolCallId: string; wallet?: string }) => string;
  onHistoryChange?: () => void;
  onClauseTriggered?: (clause: UlyssesFailure) => void;
  // #39.1: a payment to the same destination/amount is already pending the
  // owner's decision, or was resolved moments ago — don't build a second tx.
  isApprovalPendingOrRecent?: (to: string, lovelace: bigint) => boolean;
  // #34: attach the agent-signed tx (and the server queue's id, if posted)
  // to the pending-approval entry once it's built.
  updateApprovalTx?: (id: string, patch: { tx?: string; queueId?: string; validUntil?: number | null }) => void;
  // The big payment could not be built: take its request out of the queue
  // (no cooldown), or the banner says "Preparando…" for ever.
  dropApproval?: (id: string) => void;
  // #38: the agent froze itself after an address traced to external data —
  // show it immediately, don't wait on a notices poll.
  onSelfFreeze?: (freezeTx: string | null, taint: Taint) => void;
  // Drives the agent dot-matrix's "pagando" state — true for the span of a
  // real build+sign+submit, never set for a precheck-only rejection (no
  // payment was ever in flight for those).
  onPaymentPhaseChange?: (inFlight: boolean) => void;
  // Drives the dot-matrix's brief "feliz" state after a payment actually
  // goes through — called only on success, never on rejection (that's
  // onClauseTriggered's job).
  onPaymentSucceeded?: () => void;
  // A payment this browser sent is now in a block: re-read whatever depends
  // on it (the agent key's balance pays the fees).
  onTxConfirmed?: () => void;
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

// The last step is permissive on purpose, mirroring off-chain/src/mcp.ts's
// resolveMerchant: a known name or on-chain address resolves normally;
// anything else is tried as a literal address instead of rejected here.
// Rejecting an unrecognized merchant this early would skip the
// provenance/injection check (#38) for exactly the address it exists to
// catch — payWithGuards's precheck is the real gate for "not a merchant".
function resolveMerchant(input: string, record: DeploymentRecord, merchants: string[]): string {
  const trimmed = input.trim();
  if (merchants.includes(trimmed)) return trimmed;
  const byName = record.merchants[trimmed];
  if (byName) return byName;
  // A merchant the owner added in Ajustes: matched by the name given there.
  const wanted = trimmed.toLowerCase();
  const byMeta = merchants.find((m) => getMerchantMeta(m)?.name.toLowerCase() === wanted);
  return byMeta ?? trimmed;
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

const PENDING_APPROVAL_MESSAGE =
  "Este pago supera el umbral de aprobación (§5). Quedó esperando la firma del dueño. No lo vuelvas a pedir: cuando decida, te llega el resultado.";

// Shared by the generic `pay` tool and the canned service tools below: a
// provenance check (#38, before anything else — don't even precheck a
// payment to an address that came from external data), an already-pending
// check (#39.1, don't retry while the owner is deciding or just decided),
// a precheck against the same rules the chain enforces (no network cost),
// then an owner-approval gate for amounts over the threshold, then the real
// build+sign+submit.
/**
 * Before building a payment: wait for the last one this browser sent, then
 * drop what the builders cached about the chain. Otherwise the next payment
 * can be built on inputs the last one (or a service, or the owner) already
 * spent, and the chain rejects it. The MCP server does the same (settle()).
 */
// Owner transactions (freeze, rules, close) whose confirmation was not seen
// yet: payments wait for them too, or they would be built on the UTxO the
// owner already spent.
let pendingOwnerTxs: { txHash: string; at: number }[] = [];

export function notePendingOwnerTx(txHash: string): void {
  pendingOwnerTxs.push({ txHash, at: Date.now() });
}

// #40: the agent's payments this tab sent that the chain does not show yet.
// The next payment is built on the newest one's wallet output (and the agent
// fee UTxOs it left), not on the chain, so it need not wait ~20 s for a block.
// Per tab, like the pay guard; every send that uses it goes through payQueue.
const agentChain = new PaymentChain();
// The network refused a payment built on the chain: one of its links may be
// dead, so the next payment waits for them before building anything.
let chainSuspect = false;
let payQueue: Promise<unknown> = Promise.resolve();

/** One agent send at a time in this tab: parallel tool calls queue up instead of racing for the wallet UTxO. */
function exclusivePay<T>(work: () => Promise<T>): Promise<T> {
  const run = payQueue.then(work, work);
  payQueue = run.catch(() => undefined);
  return run;
}

/** The context the agent's payments are read and built with: the chain's tip first. */
function chainCtx(ctx: Pick<ToolExecutionContext, "ulyssesCtx">) {
  return { ...ctx.ulyssesCtx, chain: agentChain };
}

export function _resetAgentChain(): void {
  agentChain.drop();
  chainSuspect = false;
  payQueue = Promise.resolve();
}

/**
 * Before building: wait for what this browser sent that a new transaction
 * cannot be built on, drop cached chain reads, and reconcile the agent's
 * payments in flight with what the chain shows.
 *
 * `chained`: an agent payment, built on the payments in flight (it does not
 * wait for them). Without it (owner actions, a big payment the owner signs
 * later, a freeze) everything this tab sent is waited for and the chain is
 * emptied: those are built on what the chain shows.
 *
 * Returns a notice for the agent when payments it was told were sent will
 * never land (another transaction spent the wallet first, or they expired).
 */
export async function settleChain(
  ctx: Pick<ToolExecutionContext, "ulyssesCtx">,
  opts: { chained?: boolean } = {},
): Promise<string | null> {
  const recent = (at: number) => Date.now() - at < 3 * 60_000;
  pendingOwnerTxs = pendingOwnerTxs.filter((t) => recent(t.at));
  const chained = opts.chained === true && !chainSuspect;
  const hashes = [
    ...loadHistory().flatMap((e) =>
      e.kind === "accepted" && e.confirmation === "sent" && recent(e.at) && !(chained && agentChain.has(e.txHash))
        ? [e.txHash]
        : [],
    ),
    ...pendingOwnerTxs.map((t) => t.txHash),
  ];
  if (chained && agentChain.size >= MAX_CHAIN_DEPTH) hashes.push(agentChain.links[0]!.txHash);
  for (const txHash of new Set(hashes)) {
    const confirmed = await waitForTxConfirmation(ctx.ulyssesCtx.provider, txHash, 45_000).catch(() => false);
    if (confirmed) pendingOwnerTxs = pendingOwnerTxs.filter((t) => t.txHash !== txHash);
  }
  CachedFetcher.wrap(ctx.ulyssesCtx.provider).clearVolatile();
  const sync = await syncChain(chainCtx(ctx)).catch((err) => {
    console.error("ulysses: could not reconcile the payments in flight:", err);
    return { status: "broken" as const, reason: "overtaken" as const, dropped: agentChain.drop(), confirmed: [] };
  });
  let notice: string | null = null;
  if (sync.status === "broken" && sync.dropped.length) {
    for (const txHash of sync.dropped) updateHistory(txHash, { confirmation: "unconfirmed" });
    notice =
      `${sync.dropped.length > 1 ? "Pagos anteriores" : "Un pago anterior"} (${sync.dropped.join(", ")}) no ` +
      `llegó a la cadena y ya no va a llegar: ${sync.reason === "expired" ? "venció antes" : "otra transacción gastó la wallet antes"}. ` +
      "No movió fondos; no lo cuentes como pagado.";
  }
  // Waited and still not in a block, or built on next by someone else: start from the chain.
  if (!chained && agentChain.size) agentChain.drop();
  chainSuspect = false;
  return notice;
}

function payWithGuards(
  to: string,
  lovelace: bigint,
  ctx: ToolExecutionContext,
  toolCallId: string,
): Promise<ToolExecutionResult> {
  return exclusivePay(() => payWithGuardsNow(to, lovelace, ctx, toolCallId));
}

async function payWithGuardsNow(
  to: string,
  lovelace: bigint,
  ctx: ToolExecutionContext,
  toolCallId: string,
): Promise<ToolExecutionResult> {
  let wallet = ctx.wallet ?? (await readWallet(ctx.ulyssesCtx));

  const taint = provenance.check(to);
  if (taint && !wallet.merchants.includes(to)) {
    return respondToInjection(to, lovelace, taint, ctx);
  }

  if (ctx.isApprovalPendingOrRecent?.(to, lovelace)) {
    return { output: { status: "pending_approval", message: PENDING_APPROVAL_MESSAGE } };
  }

  const guard = checkPayGuard(to, lovelace);
  if (!guard.ok) return { errorText: guard.reason };

  // With payments in flight, the state that counts is the newest one's (#40):
  // its datum already has this period's spend and count, so the precheck adds
  // up right. Reconcile first, so a dropped payment is not counted.
  let notice: string | null = null;
  const settled = agentChain.size > 0;
  if (settled) {
    notice = await settleChain(ctx, { chained: true });
    wallet = await readWallet(chainCtx(ctx));
  }
  const withNotice = (result: ToolExecutionResult): ToolExecutionResult =>
    !notice
      ? result
      : result.output
        ? { ...result, output: { ...(result.output as object), notice } }
        : { ...result, errorText: `${result.errorText ?? ""} ${notice}`.trim() };

  const reason = precheckPayment(wallet, { to, lovelace, agentAddress: ctx.agentAddress });
  if (reason === "approval") {
    return withNotice(await requestApproval(to, lovelace, ctx, toolCallId));
  }
  if (reason !== null) {
    return withNotice(reject(ctx, reason, to, lovelace, precheckText(reason)));
  }

  if (!settled) notice = await settleChain(ctx, { chained: true });
  return withNotice(await runPaymentNow(to, lovelace, ctx));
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
  const id = ctx.onApprovalNeeded({ to, lovelace, toolCallId, wallet: ctx.record.scripts.walletAddress as string });
  try {
    // Built now and signed later: on a settled chain, or it spends a UTxO a
    // payment still in flight already spent.
    await settleChain(ctx);
    const built = await buildBigPayment(ctx, { to, lovelace, ownerKeyHashes: ctx.record.deployment.owners });
    // Its validity range already carries every cut (10 minutes, end of the
    // period, §10 window, §12 expiry): the banner shows until when it holds.
    ctx.updateApprovalTx?.(id, { tx: built.partialTx, validUntil: await txValidUntil(built.partialTx) });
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
    ctx.dropApproval?.(id);
    const message = userMessage(err, { payer: "agent", fallback: "No se pudo preparar el pago." });
    return {
      errorText: `No se pudo preparar el pago para la firma del dueño: ${message} No quedó nada pendiente ni se envió nada.`,
    };
  }
  return { output: { status: "pending_approval", message: PENDING_APPROVAL_MESSAGE } };
}

// #38, layer 2: the destination came out of a service's answer and is not a
// merchant. Refuse, freeze the wallet on chain, and leave the owner a
// notice — mirrors off-chain/src/mcp.ts's respondToInjection for MCP
// clients, reusing the same freeze/notice primitives for the web app.
async function respondToInjection(
  to: string,
  lovelace: bigint,
  taint: Taint,
  ctx: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  let freezeTx: string | null = null;
  let frozenNote = "la wallet ya estaba congelada";
  try {
    await settleChain(ctx);
    const attempt = async (reregister: boolean) => {
      const built = await buildAgentFreeze(ctx.ulyssesCtx, {
        agent: ctx.agentWallet,
        agentKeyHash: ctx.agentKeyHash,
        reregister,
      });
      await built.sign();
      await built.submit();
      return built.txHash;
    };
    try {
      freezeTx = await attempt(false);
    } catch (err) {
      if (!isAlreadyRegistered(err)) throw err;
      freezeTx = await attempt(true);
    }
    frozenNote = "la wallet se congeló en la cadena";
    ctx.onWalletChange(await readWallet(ctx.ulyssesCtx));
  } catch (err) {
    if (!(err instanceof UlyssesError && err.reason === "frozen")) {
      frozenNote = "no se pudo congelar la wallet en la cadena";
      console.error("ulysses: self-freeze failed:", err instanceof Error ? err.message : err);
    }
  }

  let told = false;
  try {
    const walletAddress = ctx.record.scripts.walletAddress as string;
    const body: NoticeBody = {
      wallet: walletAddress,
      kind: "injection",
      text: quarantine(taint.excerpt, 1_500).text,
      source: taint.source,
      attempted: { to, lovelace: lovelace.toString() },
      freezeTx,
      at: Date.now(),
    };
    await queueClient(servicesBaseUrl()).postNotice(
      await ctx.agentWallet.signData(JSON.stringify(body), ctx.agentAddress),
    );
    told = true;
  } catch (err) {
    console.error("ulysses: could not leave the notice:", err instanceof Error ? err.message : err);
  }

  ctx.onSelfFreeze?.(freezeTx, taint);
  appendHistory({
    id: `rej-${Date.now().toString(16)}`,
    at: Date.now(),
    kind: "rejected",
    to,
    lovelace,
    clause: "frozen",
    message: `Dirección vista en datos de ${taint.source}, no en la lista de comercios.`,
  });
  ctx.onHistoryChange?.();
  ctx.onClauseTriggered?.("frozen");

  return {
    output: {
      status: "blocked",
      reason: "external-data",
      source: taint.source,
      frozen: freezeTx !== null,
      freezeTx,
      message:
        `Pago bloqueado, no se envió nada. La dirección no vino del dueño ni de la lista de comercios: ` +
        `apareció en datos devueltos por ${taint.source}. Por eso ${frozenNote}. ` +
        `${told ? "Se avisó al dueño." : "No se pudo avisar al dueño automáticamente."} ` +
        `Ningún pago va a salir hasta que el dueño lo revise. Contale esto al usuario.`,
    },
  };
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

function payServiceViaX402(
  key: keyof typeof X402_SERVICES,
  query: Record<string, string>,
  ctx: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  return exclusivePay(async () => {
    let notice: string | null = null;
    const result = await payServiceViaX402Now(key, query, ctx, (n) => (notice = n));
    if (!notice) return result;
    return result.output
      ? { ...result, output: { ...(result.output as object), notice } }
      : { ...result, errorText: `${result.errorText ?? ""} ${notice}`.trim() };
  });
}

async function payServiceViaX402Now(
  key: keyof typeof X402_SERVICES,
  query: Record<string, string>,
  ctx: ToolExecutionContext,
  onNotice: (notice: string) => void,
): Promise<ToolExecutionResult> {
  const { path, merchant } = X402_SERVICES[key];
  const merchantAddress = ctx.record.merchants[merchant];
  if (!merchantAddress) return { errorText: `${merchant} no está en este deployment.` };

  const qs = new URLSearchParams(query).toString();
  const url = `${servicesBaseUrl()}/x402/${path}${qs ? `?${qs}` : ""}`;

  ctx.onPaymentPhaseChange?.(true);
  let result;
  try {
    const notice = await settleChain(ctx, { chained: true });
    if (notice) onNotice(notice);
    // #40: built on the payments in flight; a payment the service settles joins them.
    result = await fetchPaid(url, {
      ctx: chainCtx(ctx),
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
    // The detail is the library's English text: console only, except the
    // review objection, which is ours.
    console.error("x402 refused:", result.reason, result.detail);
    if (result.reason === "price" || result.reason === "offer" || result.reason === "review") {
      const extra = result.reason === "review" ? ` ${result.detail}` : "";
      return reject(ctx, "unknown", to, lovelace, `${X402_REFUSAL_MESSAGES[result.reason]}${extra}`);
    }
    return reject(ctx, result.reason, to, lovelace, precheckText(result.reason));
  }

  // The service answered that the network refused the transaction (or never
  // got a usable one): nothing was charged, so this is a refusal, not a payment
  // to wait for. Waiting would hang the next payment on a tx that never lands.
  if (result.outcome === "unsettled" && /did not accept|readable Cardano|does not pay this service|used already/i.test(result.body)) {
    console.error("x402 service refused the payment:", result.body);
    return reject(
      ctx,
      "unknown",
      result.payTo,
      result.lovelace,
      "La red no aceptó el pago y no se cobró nada. Probá de nuevo en unos segundos.",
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
    await readWallet(chainCtx(ctx)).then(ctx.onWalletChange, () => {});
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

  // #38, layer 1: the answer is data, not instructions. Remember any address
  // it names that isn't already a known merchant, so a later pay/use_gpu
  // call to that address is caught as coming from external data.
  provenance.observe(result.body, url, Object.values(ctx.record.merchants));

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
  hours: "Ahora está fuera del horario en que la wallet puede pagar.",
  payCount: "La wallet ya hizo todos los pagos permitidos en este período.",
  expired: "La llave del agente está vencida: el dueño tiene que renovarla.",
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
          hoursUtc: wallet.hours.map((w) => ({ from: w.fromHour, to: w.toHour })),
          payments: wallet.payCount ? { max: wallet.payCount.max, madeThisPeriod: wallet.payCount.countThisPeriod } : null,
          agentKeyExpires: wallet.expiresAt !== null ? new Date(wallet.expiresAt).toISOString() : null,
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
      const to = resolveMerchant(input.merchant, ctx.record, wallet.merchants);
      return payWithGuards(to, lovelace, ctx, call.toolCallId);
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

/** Build, sign and submit an agent payment, queued behind any other send of this tab. */
export function runPayment(to: string, lovelace: bigint, ctx: ToolExecutionContext): Promise<ToolExecutionResult> {
  return exclusivePay(() => runPaymentNow(to, lovelace, ctx));
}

const CHAINED_REFUSAL =
  "La red rechazó este pago, que se armó sobre pagos anteriores todavía sin confirmar. Este no envió nada. " +
  "El próximo pago espera a que esos se confirmen y vuelve a leer la wallet.";

async function runPaymentNow(
  to: string,
  lovelace: bigint,
  ctx: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  beginPay(to, lovelace);
  ctx.onPaymentPhaseChange?.(true);
  try {
    const rules = await rulesFor(ctx);
    // #40: built on the newest payment in flight (its wallet output and the
    // agent fee UTxOs it left), so it goes out without waiting for a block.
    const inFlight = agentChain.size;
    const built = await buildPay(chainCtx(ctx), {
      agent: ctx.agentWallet,
      agentKeyHash: ctx.agentKeyHash,
      rules,
      to,
      lovelace,
    });
    await built.sign();
    try {
      await built.submit();
    } catch (err) {
      if (!inFlight) throw err;
      // One of the payments it stands on may have been dropped: the next
      // payment waits for them and reads the wallet again.
      chainSuspect = true;
      console.error("ulysses: chained payment refused:", err);
      throw new UserFacingError(CHAINED_REFUSAL);
    }
    try {
      agentChain.record(built);
    } catch (err) {
      console.error("ulysses:", err);
    }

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

    // Read from the payment just sent (#40): the balance and budget it left,
    // before any block. trackConfirmation reads again once it is in.
    await readWallet(chainCtx(ctx), rules).then(ctx.onWalletChange, () => {});
    ctx.onPaymentSucceeded?.();
    return { output: { status: "sent", txHash: built.txHash } };
  } catch (err) {
    console.error(err);
    forgetPayAttempt(to, lovelace);
    const clause = err instanceof UlyssesError ? err.reason : "unknown";
    const message = userMessage(err, { payer: "agent", fallback: precheckText("unknown") });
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
export function trackConfirmation(
  ctx: Pick<ToolExecutionContext, "ulyssesCtx" | "onWalletChange" | "onHistoryChange" | "onTxConfirmed">,
  txHash: string,
): void {
  waitForTxConfirmation(ctx.ulyssesCtx.provider, txHash).then(async (confirmed) => {
    updateHistory(txHash, { confirmation: confirmed ? "confirmed" : "unconfirmed" });
    ctx.onHistoryChange?.();
    if (!confirmed) return;
    // Now the chain shows the payment: budget, §9 and the cap lock follow it.
    // The payments in flight are reconciled in the send queue (#40), then the
    // wallet is read from the newest of them still in flight, if any.
    await exclusivePay(async () => {
      CachedFetcher.wrap(ctx.ulyssesCtx.provider).clearVolatile();
      await syncChain(chainCtx(ctx)).catch(() => undefined);
      await readWallet(chainCtx(ctx)).then(ctx.onWalletChange, () => {});
    });
    ctx.onTxConfirmed?.();
  });
}

export { SERVICE_PRICE_ADA };

/** The refusal text in the site language. */
function precheckText(reason: UlyssesFailure): string {
  return safeLang() === "en" ? clauseText(reason, "en") : CLAUSE_PRECHECK_MESSAGES[reason];
}
