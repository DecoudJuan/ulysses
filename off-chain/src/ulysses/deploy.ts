/**
 * Ulysses: create a wallet. Four transactions, all paid and signed by an owner:
 *
 * 1. Launch the wallet's settings (contracts-library Settings): the agent is
 *    the only member, threshold 1. Also leaves a spare output, so the owner
 *    always has the seeds the next steps need.
 * 2. Mint the factory limits (`ulysses_limits`) and register `ulysses_admin`.
 * 3. Mint the wallet (contracts-library smart wallet) with its first rules,
 *    authorized by `ulysses_admin`.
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
  walletDatumToData,
  walletMintRedeemer,
} from "@contracts-library/meshjs";
import { guard } from "@meshsdk/core";

import {
  assignSlots,
  feeConfigData,
  initialRuleData,
  type ProtocolDeployment,
  protocolFeeSettings,
  ULYSSES_LIMITS_TOKEN_NAME,
  ULYSSES_WALLET_TOKEN_NAME,
  MERCHANT_SLOTS,
  type UlyssesConfig,
  type UlyssesDeployment,
  ulyssesScripts,
  type Ref,
  type Rule,
} from "./scripts.js";
import { buildDeposit, cleanUtxo, invoke, type UlyssesProvider, register } from "./wallet.js";
import { publishReferenceScripts, referenceScripts, source } from "./refs.js";

export interface DeployInput {
  provider: UlyssesProvider;
  network: NetworkInput;
  networkId: 0 | 1;
  owner: TxWallet;
  config: UlyssesConfig;
  rules: Rule[];
  depositLovelace: bigint;
  /** Signs, submits and waits for a transaction; returns its hash. */
  send: (built: BuiltTx) => Promise<string>;
  /**
   * The owner key that signs the wallet's creation (the `owner` wallet's key).
   * Defaults to `config.owners[0]`; must be one of `config.owners`.
   */
  signerKeyHash?: string;
}

/** Every script a wallet cites by reference (published at its limits address). */
export function referenceScriptList(s: ReturnType<typeof ulyssesScripts>, rules: Rule[]) {
  return [
    s.wallet,
    s.admin,
    s.depositScript,
    ...rules.map((r) => s.ruleScript(r)),
    // Every merchant slot, so the agent can freeze without carrying a script.
    ...MERCHANT_SLOTS.map((slot) => s.merchantScript(slot)),
    // The per-payment and per-merchant caps the owner may add later: a
    // payment cites every rule, so they must be references too.
    ...s.paymentCapMenu.map((c) => s.paymentCapScript(c.ada)),
    ...s.merchantCapSlots.map((m) => s.merchantCapScript(m.slot)),
    // The payment windows, payment counts and agent key expiry slots.
    ...s.hoursMenu.map((h) => s.hoursScript(h)),
    ...s.paymentCountMenu.map((c) => s.paymentCountScript(c.max)),
    ...s.expirySlots.map((e) => s.expiryScript(e.slot)),
  ];
}

const ref = (u: UTxO): Ref => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex });

async function ownerUtxos(provider: UlyssesProvider, owner: TxWallet): Promise<UTxO[]> {
  return provider.fetchAddressUTxOs(await owner.getChangeAddress());
}

/** Create a Ulysses wallet. Returns the deployment record to save. */
export async function deployUlysses(input: DeployInput): Promise<UlyssesDeployment> {
  const { provider, network, owner, config } = input;
  const builder = new TxBuilder({ network, provider });
  const ownerAddress = await owner.getChangeAddress();
  const signer = input.signerKeyHash ?? config.owners[0]!;
  if (!config.owners.includes(signer)) throw new Error("The signing key is not one of the owners");

  // 1. Settings, plus a spare output for later seeds.
  const [settingsSeed] = await ownerUtxos(provider, owner);
  if (!settingsSeed) throw new Error("The owner wallet has no UTxOs");
  const partial: UlyssesDeployment = {
    ...config,
    networkId: input.networkId,
    settingsSeed: ref(settingsSeed),
    limitsSeed: ref(settingsSeed),
    walletSeed: ref(settingsSeed),
  };
  const settings = ulyssesScripts(partial).settings;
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
          minUtxoLovelace: 3_000_000n,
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
  // The smallest pure-ADA outputs (the spares above): the large change stays
  // free for the reference scripts, whose builds pick the largest first.
  const lovelaceOf = (u: UTxO) => BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");
  const pure = utxos
    .filter((u) => u.output.amount.length === 1)
    .sort((a, b) => (lovelaceOf(a) < lovelaceOf(b) ? -1 : lovelaceOf(a) > lovelaceOf(b) ? 1 : 0));
  const [limitsSeed, walletSeed] = pure.length >= 2 ? pure : utxos;
  if (!limitsSeed || !walletSeed) throw new Error("The owner wallet needs at least two UTxOs");
  const deployment: UlyssesDeployment = { ...partial, limitsSeed: ref(limitsSeed), walletSeed: ref(walletSeed) };
  const s = ulyssesScripts(deployment);
  const rules = assignSlots([], input.rules);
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
          assets: { [ULYSSES_LIMITS_TOKEN_NAME]: 1n },
        }),
        output({
          address: s.limitsAddress,
          // The datum lists every menu hash (about 30 of them): 8 tADA covers its min-UTxO.
          value: { lovelace: 8_000_000n, [s.limitsUnit]: 1n },
          datum: { type: "inline", data: s.limitsDatum },
        }),
        registerWithdrawalScript(s.admin),
      ],
      { payer: owner, canSelect: (u) => !isWalletSeed(u as never) },
    ),
  );

  // Reference scripts, cited by every later transaction (see refs.ts).
  await publishReferenceScripts(
    { provider, network },
    {
      payer: owner,
      address: s.limitsAddress,
      scripts: referenceScriptList(s, rules),
      send: input.send,
    },
  );
  const refs = await referenceScripts(provider, s.limitsAddress);

  // 3. The wallet, with its first rules, authorized by ulysses_admin.
  const found = (await provider.fetchAddressUTxOs(s.limitsAddress, s.limitsUnit))[0];
  const limitsUtxo = found && cleanUtxo(found);
  if (!limitsUtxo) throw new Error("Factory limits not found after minting them");
  await input.send(
    await builder.build(
      [
        referenceInput({ utxo: limitsUtxo }),
        guard.pubKey({ keyHash: signer }),
        // Same parts as the library's walletMintParts, with room for a larger
        // datum: its fixed 1.5 tADA is below the min-UTxO once a wallet has
        // three or more rules.
        invoke(source(s.admin, refs)),
        rules.map((r) => register(s.ruleScript(r), refs)),
        register(s.depositScript, refs),
        mint.plutus({
          script: source(s.wallet, refs),
          redeemer: { data: (tx) => walletMintRedeemer(tx.output("wallet")) },
          assets: { [ULYSSES_WALLET_TOKEN_NAME]: 1n },
        }),
        spend.pubKey({ utxo: walletSeed }),
        output({
          label: "wallet",
          address: s.walletAddress,
          value: { lovelace: 5_000_000n, [s.walletUnit]: 1n },
          datum: {
            type: "inline",
            data: walletDatumToData({
              spenders: rules.map((r) => ({ scriptHash: s.ruleHash(r), data: initialRuleData(r) })),
              depositors: [{ scriptHash: s.depositHash, data: 0 }],
            }),
          },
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

/**
 * Launch the protocol fee settings (once for the whole protocol, by the Ulysses
 * treasury). Changing the fee later goes through Settings propose/apply, so it
 * only takes effect after `applyDelayMs`.
 */
export async function deployProtocol(input: {
  provider: UlyssesProvider;
  network: NetworkInput;
  networkId: 0 | 1;
  treasury: TxWallet;
  treasuryKeyHash: string;
  fee: ProtocolDeployment["fee"];
  applyDelayMs: number;
  send: (built: BuiltTx) => Promise<string>;
}): Promise<ProtocolDeployment> {
  const [seed] = await ownerUtxos(input.provider, input.treasury);
  if (!seed) throw new Error("The treasury wallet has no UTxOs");
  const protocol: ProtocolDeployment = {
    seed: ref(seed),
    authKeyHash: input.treasuryKeyHash,
    applyDelayMs: input.applyDelayMs,
    fee: input.fee,
  };
  const { script } = protocolFeeSettings(protocol, input.networkId);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  await input.send(
    await builder.build(
      launchParts({
        script,
        seedUtxo: seed,
        datum: { current: feeConfigData(input.fee), next: null, nextApply: null },
        applyAuth: { kind: "key", hash: input.treasuryKeyHash },
        minUtxoLovelace: 3_000_000n,
        networkId: input.networkId,
      }),
      { payer: input.treasury },
    ),
  );
  return protocol;
}
