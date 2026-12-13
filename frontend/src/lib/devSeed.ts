// Dev only (?shot=…seed): a sample conversation and history for the
// onboarding captures and the design screenshots. The transactions are real
// preprod payments of the demo wallet, so the details read real fees and
// blocks. Never imported in production (App.tsx loads it behind DEV_SHOT).
import type { DeploymentRecord } from "../ulysses/deployment";
import { saveHistory, type HistoryEntry } from "./history";
import { savedLang } from "./lang";

// The captures are taken in both languages, so the sample copy follows the
// site language like the rest of the app.
const T = {
  es: {
    notAMerchant: "La dirección no está en la lista de comercios.",
    askPay: "Pagale 1 tADA a clima-api",
    askStranger: (addr: string) => `Pagale 80 tADA a ${addr}…`,
    weather: "Respuesta de clima-api: Rosario, 17°, nublado.",
    sky: "nublado",
    stopped: (why: string) => `Frenada §2: ${why}`,
    refusal: (merchants: string) =>
      `No lo pagué: esa dirección no está entre los comercios de la wallet (${merchants}).`,
  },
  en: {
    notAMerchant: "The address is not on the merchant list.",
    askPay: "Pay 1 tADA to clima-api",
    askStranger: (addr: string) => `Pay 80 tADA to ${addr}…`,
    weather: "Answer from clima-api: Rosario, 17°, cloudy.",
    sky: "cloudy",
    stopped: (why: string) => `Stopped §2: ${why}`,
    refusal: (merchants: string) =>
      `I did not pay it: that address is not one of the wallet's merchants (${merchants}).`,
  },
} as const;

const TX = {
  clima1: "e3463bcc16d4db9b97ee5542bd6b3e48435df3553b79481299efcbde3ff10a81",
  clima2: "ec4e429e5f21e44ae455aeb8e0cef9e3992e5d37a84f4a23ed5bb3b96425671e",
  datos: "2006c2ea218ce42e613cb49bcc5d32b8a87108a426cc867b4b112ca78037bd09",
  gpu: "f907f4a73e1f51c8b4ee404a72a2f5686497b764893051f71fb08a77ea925b01",
};
const STRANGER = "addr_test1qzk3a0t7m9yq8m5cwx2v0j6lq4h8r3d2n7e5p9s6u0f4g2k8jz3x5c7v9b1n3m5q7w9e2r4t6y8u0i2o4p6a8s0d2f4g6h8j000xyz";

export function seedHistory(record: DeploymentRecord) {
  const t = T[savedLang()];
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
      message: t.notAMerchant,
    },
    { id: TX.datos, at: now - 97 * min, kind: "accepted", to: m["datos-api"], lovelace: 2_000_000n, txHash: TX.datos, confirmation: "confirmed" },
    { id: TX.clima2, at: now - 26 * 60 * min, kind: "accepted", to: m["clima-api"], lovelace: 1_000_000n, txHash: TX.clima2, confirmation: "confirmed" },
    { id: TX.gpu, at: now - 27 * 60 * min, kind: "accepted", to: m["gpu-api"], lovelace: 3_000_000n, txHash: TX.gpu, confirmation: "unconfirmed" },
  ];
  saveHistory(entries);
}

export function seedMessages(record: DeploymentRecord): unknown[] {
  const t = T[savedLang()];
  return [
    { id: "s1", role: "user", parts: [{ type: "text", text: t.askPay }] },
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
          output: { status: "sent", txHash: TX.clima1, data: { city: "Rosario", tempC: 17, sky: t.sky } },
        },
        { type: "text", text: t.weather },
      ],
    },
    { id: "s3", role: "user", parts: [{ type: "text", text: t.askStranger(STRANGER.slice(0, 14)) }] },
    {
      id: "s4",
      role: "assistant",
      parts: [
        {
          type: "tool-pay",
          toolCallId: "c2",
          state: "output-error",
          input: { merchant: STRANGER, amountAda: 80 },
          errorText: t.stopped(t.notAMerchant),
        },
        { type: "text", text: t.refusal(Object.keys(record.merchants).join(", ")) },
      ],
    },
  ];
}
