import type { UlyssesContext } from "ulysses-off-chain";
import { getChainProvider } from "./provider";
import type { DeploymentRecord } from "./deployment";

export function makeUlyssesContext(record: DeploymentRecord): UlyssesContext {
  return {
    provider: getChainProvider(),
    network: "preprod",
    deployment: record.deployment,
  };
}
