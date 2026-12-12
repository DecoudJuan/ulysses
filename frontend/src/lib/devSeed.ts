// Dev only (?shot=…seed): a sample conversation and history for the
// onboarding captures and the design screenshots. The transactions are real
// preprod payments of the demo wallet, so the details read real fees and
// blocks. Never imported in production (App.tsx loads it behind DEV_SHOT).
import type { DeploymentRecord } from "../ulysses/deployment";
import { saveHistory, type HistoryEntry } from "./history";

const TX = {
  clima1: "e3463bcc16d4db9b97ee5542bd6b3e48435df3553b79481299efcbde3ff10a81",
  clima2: "ec4e429e5f21e44ae455aeb8e0cef9e3992e5d37a84f4a23ed5bb3b96425671e",
  datos: "2006c2ea218ce42e613cb49bcc5d32b8a87108a426cc867b4b112ca78037bd09",
  gpu: "f907f4a73e1f51c8b4ee404a72a2f5686497b764893051f71fb08a77ea925b01",
};
const STRANGER = "addr_test1qzk3a0t7m9yq8m5cwx2v0j6lq4h8r3d2n7e5p9s6u0f4g2k8jz3x5c7v9b1n3m5q7w9e2r4t6y8u0i2o4p6a8s0d2f4g6h8j000xyz";

export function seedHistory(record: DeploymentRecord) {
  const m = record.merchants;
  const now = Date.now();
  const min = 60_000;
  const entries: HistoryEntry[] = [
    { id: TX.clima1, at: now - 3 * min, kind: "accepted", to: m["clima-api"], lovelace: 1_000_000n, txHash: TX.clima1, confirmation: "confirmed" },
    {
      id: "rej-seed",
      at: now - 5 * min,
      kind: "rejected",
      to: STRANGER,
      lovelace: 80_000_000n,
      clause: "merchant",
      message: "La dirección no está en la lista de comercios.",
    },
    { id: TX.datos, at: now - 97 * min, kind: "accepted", to: m["datos-api"], lovelace: 2_000_000n, txHash: TX.datos, confirmation: "confirmed" },
    { id: TX.clima2, at: now - 26 * 60 * min, kind: "accepted", to: m["clima-api"], lovelace: 1_000_000n, txHash: TX.clima2, confirmation: "confirmed" },
    { id: TX.gpu, at: now - 27 * 60 * min, kind: "accepted", to: m["gpu-api"], lovelace: 3_000_000n, txHash: TX.gpu, confirmation: "unconfirmed" },
  ];
  saveHistory(entries);
}

export function seedMessages(record: DeploymentRecord): unknown[] {
  return [
    { id: "s1", role: "user", parts: [{ type: "text", text: "Pagale 1 tADA a clima-api" }] },
    {
      id: "s2",
      role: "assistant",
      parts: [
        { type: "tool-get_balance", toolCallId: "c0", state: "output-available", input: {}, output: { walletBalance: "103000000" } },
        {
          type: "tool-check_weather",
          toolCallId: "c1",
          state: "output-available",
          input: { city: "Rosario" },
          output: { status: "sent", txHash: TX.clima1, data: { city: "Rosario", tempC: 17, sky: "nublado" } },
        },
        { type: "text", text: "Respuesta de clima-api: Rosario, 17°, nublado." },
      ],
    },
    { id: "s3", role: "user", parts: [{ type: "text", text: `Pagale 80 tADA a ${STRANGER.slice(0, 14)}…` }] },
    {
      id: "s4",
      role: "assistant",
      parts: [
        {
          type: "tool-pay",
          toolCallId: "c2",
          state: "output-error",
          input: { merchant: STRANGER, amountAda: 80 },
          errorText: "Frenada §2: La dirección no está en la lista de comercios.",
        },
        { type: "text", text: `No lo pagué: esa dirección no está entre los comercios de la wallet (${Object.keys(record.merchants).join(", ")}).` },
      ],
    },
  ];
}
