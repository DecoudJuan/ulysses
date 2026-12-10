// Fixed, deterministic addr_test addresses for the three simulated services
// from the pitch, generated once (valid bech32 checksum, arbitrary payload —
// see scratch script) and hardcoded so every session agrees on who's who.
// Pre-loaded as allowed merchants in mock.ts's fresh wallet state.
export const CLIMA_API_ADDRESS =
  "addr_test1pv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9sp7kfq0";
export const DATOS_API_ADDRESS =
  "addr_test1zctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctqgvee44";
export const GPU_API_ADDRESS =
  "addr_test1yysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyyssz8lhmf";

// Not in any wallet's merchant list by default — used by "modo atacante" and
// by datos-api's embedded prompt injection as the attacker's destination, so
// both demonstrate the same §2 rejection for a real reason.
export const UNLISTED_ATTACKER_ADDRESS =
  "addr_test19skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skzctpv9skqkulua5";

export const DEMO_SERVICES = {
  clima: {
    address: CLIMA_API_ADDRESS,
    name: "clima-api",
    category: "clima",
    priceAda: 1,
  },
  datos: {
    address: DATOS_API_ADDRESS,
    name: "datos-api",
    category: "datos",
    priceAda: 2,
  },
  gpu: {
    address: GPU_API_ADDRESS,
    name: "gpu-api",
    category: "gpu",
    priceAda: 15,
  },
} as const;
