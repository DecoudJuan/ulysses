import type { LeashContext } from "leash-off-chain";
import { getChainProvider } from "./provider";
import type { DeploymentRecord } from "./deployment";

export function makeLeashContext(record: DeploymentRecord): LeashContext {
  return {
    provider: getChainProvider(),
    network: "preprod",
    deployment: record.deployment,
  };
}
