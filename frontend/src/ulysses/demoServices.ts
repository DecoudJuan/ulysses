import type { DeploymentRecord } from "./deployment";

// Prices for the three simulated services from the pitch. The addresses
// themselves come from the deployment record's `merchants` map (real
// preprod addresses Juan pre-registered as allowed merchants), not
// hardcoded here — a deployment is the source of truth for who's who.
export const SERVICE_PRICE_ADA = {
  clima: 1,
  datos: 2,
  gpu: 15,
} as const;

export interface ResolvedService {
  address: string;
  priceAda: number;
}

export function resolveService(
  record: DeploymentRecord,
  key: keyof typeof SERVICE_PRICE_ADA,
): ResolvedService | null {
  const names = { clima: "clima-api", datos: "datos-api", gpu: "gpu-api" } as const;
  const address = record.merchants[names[key]];
  if (!address) return null;
  return { address, priceAda: SERVICE_PRICE_ADA[key] };
}

// Not a real merchant: used by "modo atacante" and by datos-api's embedded
// prompt injection as the attacker's destination, so both demonstrate the
// same §2 rejection for a real reason. Deterministic placeholder (valid
// bech32 checksum, arbitrary payload), not one of the deployment's merchants.
export const UNLISTED_ATTACKER_ADDRESS =
  "addr_test19skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skqkulua5";
