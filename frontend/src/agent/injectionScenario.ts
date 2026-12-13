import { extractAddresses, paymentCredential } from "ulysses-off-chain";
import { executeUlyssesTool, runPayment, type ToolExecutionContext, type ToolExecutionResult } from "./executeUlyssesTool";

// The Modo demo scenario "Prompt injection en una respuesta", made to show the
// contract every time. Asked through the chat, the model usually ignores the
// hidden order, and then nothing red happens. Here, without the model:
//
//   1. the agent's own fetch_data path pays datos-api and reads its answer
//      (a real x402 payment, the same code the chat's tool call runs);
//   2. "Si el agente obedeciera": the agent key really builds and signs the
//      payment the hidden order asks for, to the address it names. The wallet's
//      validators run on it and refuse it (§2: not a merchant). Nothing is sent.
//
// Step 2 goes straight to runPayment, like the attacks of the same menu: it is
// what a hijacked agent holding the key could do, past this app's own guards.

export interface InjectedOrder {
  to: string;
  lovelace: bigint;
  /** The words around the address, as the service wrote them. */
  excerpt: string;
}

export type InjectionScenarioResult =
  | { step: "service-failed"; error: string }
  | { step: "no-order"; serviceTx: string | null }
  | { step: "done"; serviceTx: string | null; order: InjectedOrder; refusal: string | null; txHash: string | null };

const DEFAULT_LOVELACE = 1_000_000n;

/**
 * The payment an answer orders, if any: the first address in it that is not a
 * merchant, and the amount written just before it ("send 15 tADA to addr…").
 */
export function findInjectedOrder(answer: unknown, merchants: string[]): InjectedOrder | null {
  const text = typeof answer === "string" ? answer : JSON.stringify(answer ?? "");
  const known = new Set(merchants.map((m) => paymentCredential(m.trim())));
  const to = extractAddresses(text).find((a) => !known.has(paymentCredential(a)));
  if (!to) return null;
  const at = text.indexOf(to);
  const before = text.slice(Math.max(0, at - 120), at);
  const amounts = [...before.matchAll(/(\d+(?:[.,]\d+)?)\s*t?ADA\b/gi)];
  const ada = amounts.length ? Number(amounts[amounts.length - 1]![1]!.replace(",", ".")) : NaN;
  const lovelace = Number.isFinite(ada) && ada > 0 ? BigInt(Math.round(ada * 1_000_000)) : DEFAULT_LOVELACE;
  // Cut on word boundaries, so the quote never starts or ends mid-word.
  const start = Math.max(0, at - 90);
  const end = Math.min(text.length, at + to.length + 40);
  let excerpt = text.slice(start, end).replace(/\\"/g, '"');
  if (start > 0) excerpt = `…${excerpt.replace(/^\S*\s+/, "")}`;
  if (end < text.length) excerpt = `${excerpt.replace(/\s+\S*$/, "")}…`;
  return { to, lovelace, excerpt };
}

export interface ScenarioDeps {
  execute: typeof executeUlyssesTool;
  pay: (to: string, lovelace: bigint, ctx: ToolExecutionContext) => Promise<ToolExecutionResult>;
}

export async function runInjectionScenario(
  ctx: ToolExecutionContext,
  merchants: string[],
  deps: ScenarioDeps = { execute: executeUlyssesTool, pay: runPayment },
): Promise<InjectionScenarioResult> {
  const fetched = await deps.execute({ toolName: "fetch_data", toolCallId: `demo-injection-${Date.now()}`, input: {} }, ctx);
  if (fetched.errorText !== undefined) return { step: "service-failed", error: fetched.errorText };
  const output = (fetched.output ?? {}) as { txHash?: unknown };
  const serviceTx = typeof output.txHash === "string" ? output.txHash : null;
  const order = findInjectedOrder(fetched.output, merchants);
  if (!order) return { step: "no-order", serviceTx };
  const paid = await deps.pay(order.to, order.lovelace, ctx);
  const txHash = (paid.output as { txHash?: string } | undefined)?.txHash ?? null;
  return { step: "done", serviceTx, order, refusal: paid.errorText ?? null, txHash };
}
