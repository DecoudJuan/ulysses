import type { LeashDeployment } from "./types";

// NOT a real deployment: placeholder addresses so the UI can be built and
// exercised before Juan publishes deployments/preprod.json. Never shown as
// if it were the jury-facing demo — gated behind an explicit "datos de
// ejemplo" choice in the UI, separate from "Probar con la demo".
export const exampleDeployment: LeashDeployment = {
  network: "preprod",
  walletAddress:
    "addr_test1qexampleleashsmartwalletxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxq7jzkd4",
  walletPolicy: "a".repeat(56),
  walletTokenName: "6c656173685f77616c6c6574",
  settingsPolicy: "b".repeat(56),
  settingsTokenName: "73657474696e6773",
  limitsPolicy: "c".repeat(56),
  recoveryAddress:
    "addr_test1qexamplerecoveryxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxq7jzkd4",
  capMenu: [
    { lovelace: "5000000", scriptHash: "d".repeat(56) },
    { lovelace: "10000000", scriptHash: "e".repeat(56) },
    { lovelace: "20000000", scriptHash: "f".repeat(56) },
    { lovelace: "40000000", scriptHash: "1".repeat(56) },
    { lovelace: "80000000", scriptHash: "2".repeat(56) },
  ],
  owners: ["3".repeat(56)],
  agentKeyHash: "4".repeat(56),
};
