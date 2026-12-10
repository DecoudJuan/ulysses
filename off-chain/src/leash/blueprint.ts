/**
 * The on-chain blueprint, bundled at build time from ../blueprint/plutus.json
 * (see scripts/bundle-blueprint.mjs), so consumers never supply validators.
 */
import { bundledBlueprint } from "../blueprint.generated.js";

/** The fields of a CIP-57 blueprint this library reads. */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

export function getBlueprint(): Blueprint {
  if (bundledBlueprint === null) {
    throw new Error("No blueprint bundled: build the on-chain component, then run `just build`.");
  }
  return bundledBlueprint as Blueprint;
}

/**
 * Compiled code of a validator by its "<validator>.<purpose>" suffix (Aiken
 * prefixes titles with the module name).
 */
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find((v) => v.title === suffix || v.title.endsWith(`.${suffix}`));
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return validator.compiledCode;
}
