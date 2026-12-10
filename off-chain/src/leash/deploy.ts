/**
 * Leash: create a wallet. Four transactions, all paid and signed by an owner:
 *
 * 1. Launch the wallet's settings (contracts-library Settings): the agent is
 *    the only member, threshold 1. Also leaves a spare output, so the owner
 *    always has the seeds the next steps need.
 * 2. Mint the factory limits (`leash_limits`) and register `leash_admin`.
 * 3. Mint the wallet (contracts-library smart wallet) with its first rules,
 *    authorized by `leash_admin`.
 * 4. Deposit the starting budget.
 *
 * Seeds are picked before step 2 because the limits datum must name the
 * wallet's hash, which depends on the wallet's seed. Step 2 is told not to
 * spend it.
 */
import {
  type BuiltTx,
  mConStr0,
  mint,
  type NetworkInput,
  output,
  referenceInput,
  spend,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  launchParts,
  registerWithdrawalScript,
  walletConfigToData,
  walletMintParts,
} from "@contracts-library/meshjs";
import { guard } from "@meshsdk/core";

import {
  initialRuleData,
  LEASH_LIMITS_TOKEN_NAME,
  LEASH_WALLET_TOKEN_NAME,
  type LeashConfig,
  type LeashDeployment,
  leashScripts,
  type Ref,
  type Rule,
} from "./scripts.js";
import { buildDeposit, cleanUtxo, type LeashProvider } from "./wallet.js";

export interface DeployInput {
  provider: LeashProvider;
  network: NetworkInput;
  networkId: 0 | 1;
  owner: TxWallet;
  config: LeashConfig;
  rules: Rule[];
  depositLovelace: bigint;
  /** Signs, submits and waits for a transaction; returns its hash. */
  send: (built: BuiltTx) => Promise<string>;
}

const ref = (u: UTxO): Ref => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex });

async function ownerUtxos(provider: LeashProvider, owner: TxWallet): Promise<UTxO[]> {
  return provider.fetchAddressUTxOs(await owner.getChangeAddress());
}

/** Create a Leash wallet. Returns the deployment record to save. */
export async function deployLeash(input: DeployInput): Promise<LeashDeployment> {
  const { provider, network, owner, config } = input;
  const builder = new TxBuilder({ network, provider });
  const ownerAddress = await owner.getChangeAddress();

  // 1. Settings, plus a spare output for later seeds.
  const [settingsSeed] = await ownerUtxos(provider, owner);
  if (!settingsSeed) throw new Error("The owner wallet has no UTxOs");
  const partial: LeashDeployment = {
    ...config,
    networkId: input.networkId,
    settingsSeed: ref(settingsSeed),
    limitsSeed: ref(settingsSeed),
    walletSeed: ref(settingsSeed),
  };
  const settings = leashScripts(partial).settings;
  await input.send(
    await builder.build(
      [
        launchParts({
          script: settings,
          seedUtxo: settingsSeed,
          datum: {
            current: walletConfigToData({ members: [config.agentKeyHash], threshold: 1 }),
            next: null,
            nextApply: null,
          },
          applyAuth: { kind: "key", hash: config.owners[0]! },
          networkId: input.networkId,
        }),
        output({ address: ownerAddress, value: { lovelace: 5_000_000n } }),
        output({ address: ownerAddress, value: { lovelace: 5_000_000n } }),
      ],
      { payer: owner },
    ),
  );

  // 2. Pick the two remaining seeds, then mint the limits without spending the wallet's.
  const utxos = await ownerUtxos(provider, owner);
  const pure = utxos.filter((u) => u.output.amount.length === 1);
  const [limitsSeed, walletSeed] = pure.length >= 2 ? pure : utxos;
  if (!limitsSeed || !walletSeed) throw new Error("The owner wallet needs at least two UTxOs");
  const deployment: LeashDeployment = { ...partial, limitsSeed: ref(limitsSeed), walletSeed: ref(walletSeed) };
  const s = leashScripts(deployment);
  const isWalletSeed = (u: { txHash?: string; outputIndex?: number; input?: Ref }) => {
    const r = u.input ?? (u as Ref);
    return r.txHash === walletSeed.input.txHash && r.outputIndex === walletSeed.input.outputIndex;
  };

  await input.send(
    await builder.build(
      [
        spend.pubKey({ utxo: limitsSeed }),
        mint.plutus({
          script: s.limits,
          redeemer: { data: mConStr0([]) },
          assets: { [LEASH_LIMITS_TOKEN_NAME]: 1n },
        }),
        output({
          address: s.limitsAddress,
          value: { lovelace: 3_000_000n, [s.limitsUnit]: 1n },
          datum: { type: "inline", data: s.limitsDatum },
        }),
        registerWithdrawalScript(s.admin),
      ],
      { payer: owner, canSelect: (u) => !isWalletSeed(u as never) },
    ),
  );

  // 3. The wallet, with its first rules, authorized by leash_admin.
  const found = (await provider.fetchAddressUTxOs(s.limitsAddress, s.limitsUnit))[0];
  const limitsUtxo = found && cleanUtxo(found);
  if (!limitsUtxo) throw new Error("Factory limits not found after minting them");
  await input.send(
    await builder.build(
      [
        referenceInput({ utxo: limitsUtxo }),
        guard.pubKey({ keyHash: config.owners[0]! }),
        walletMintParts({
          script: s.wallet,
          walletTokenName: LEASH_WALLET_TOKEN_NAME,
          seedUtxo: walletSeed,
          datum: {
            spenders: input.rules.map((r) => ({ scriptHash: s.ruleHash(r), data: initialRuleData(r) })),
            depositors: [],
          },
          admin: { kind: "script", hash: s.adminHash },
          authorizer: { scriptCbor: s.admin.code },
          registerScripts: input.rules.map((r) => s.ruleScript(r)),
          networkId: input.networkId,
        }),
      ],
      { payer: owner },
    ),
  );

  // 4. Starting budget.
  if (input.depositLovelace > 0n) {
    await input.send(
      await buildDeposit({ provider, network, deployment }, { payer: owner, lovelace: input.depositLovelace }),
    );
  }
  return deployment;
}
