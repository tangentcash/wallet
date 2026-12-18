import { Box, Button, Dialog, Flex, IconButton, Select, Spinner, Switch, Text, TextField, Tooltip } from "@radix-ui/themes";
import { mdiClose, mdiMinus, mdiPlus } from "@mdi/js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { AssetId, Chain, Signing, Uint256 } from "tangentsdk/algorithm";
import { RPC } from "tangentsdk/rpc";
import { Assetlist } from "tangentsdk/assetlist";
import { UiUtil } from "tangentsdk/ui";
import { Whitelist } from "tangentsdk/whitelist";
import { AppData } from "../core/app";
import { NativeBuilder, TransferRecipient, WithdrawQuote } from "../core/program";
import { AlertBox, AlertType } from "./alert";
import { AssetImage } from "./asset-image";
import { AssetName } from "./asset-name";
import BigNumber from "bignumber.js";
import Icon from "./icon";

export type SetupSection = 'production' | 'participation' | 'attestation' | 'bridges' | 'migrations';

const SETUP_TABS: { id: SetupSection, label: string }[] = [
  { id: 'production', label: 'Production' },
  { id: 'participation', label: 'Participation' },
  { id: 'attestation', label: 'Attestations' },
  { id: 'bridges', label: 'Vaults' },
  { id: 'migrations', label: 'Migrations' }
];

function toApprovePath(transaction: string, back?: string): string {
  return `/approve?transaction=${encodeURIComponent(transaction)}${back != null && back.length > 0 ? '&back=' + encodeURIComponent(back) : ''}`;
}
function toFeeQuantity(value: any): BigNumber {
  if (BigNumber.isBigNumber(value))
    return value as BigNumber;
  if (typeof value == 'string' && value.length > 2 && value.startsWith('0x'))
    return new BigNumber(value.substring(2), 16);
  return new BigNumber(value == null || value == '' ? 0 : value);
}
function IconButton2(props: { index: number, total: number, onAdd: () => void, onRemove: () => void }) {
  return (
    <button className="pct" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={props.index == 0 ? props.onAdd : props.onRemove}>
      <Icon path={props.index == 0 ? mdiPlus : mdiMinus} size={0.6}></Icon>{ props.index == 0 ? 'Add' : 'Remove' }
    </button>
  );
}

export function PayDialog(props: { open: boolean, onOpenChange: (open: boolean) => void, initialAddress?: string, initialAsset?: AssetId | null, back?: string }) {
  const navigate = useNavigate();
  const ownerAddress = AppData.getWalletAddress() || '';
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [assets, setAssets] = useState<any[]>([]);
  const [asset, setAsset] = useState(-1);
  const [to, setTo] = useState<TransferRecipient[]>([{ address: '', value: '' }]);
  const payAsset = asset != -1 ? assets[asset] : null;
  const sendingValue = useMemo((): BigNumber => to.reduce((value, next) => {
    try {
      const numeric = new BigNumber(String(next.value).trim());
      return numeric.isFinite() && numeric.isPositive() ? value.plus(numeric) : value;
    } catch {
      return value;
    }
  }, new BigNumber(0)), [to]);
  const error = useMemo((): string | null => {
    if (payAsset == null)
      return 'Select paying asset';

    for (let i = 0; i < to.length; i++) {
      const payment = to[i];
      const address = String(payment.address || '').trim();
      if (address == ownerAddress)
        return `Payment ${i + 1}: paying to yourself`;

      const publicKeyHash = Signing.decodeAddress(address);
      if (!publicKeyHash || publicKeyHash.data.length != 20)
        return `Payment ${i + 1}: not a valid tangent address`;

      try {
        const numeric = new BigNumber(String(payment.value).trim());
        if (!numeric.isFinite() || !numeric.isPositive())
          throw false;
      } catch {
        return `Payment ${i + 1}: not a valid value`;
      }
    }

    if (!sendingValue.gt(0))
      return 'Spending too little';
    else if (sendingValue.gt(payAsset.balance))
      return 'Spending too much';

    return null;
  }, [payAsset, to, ownerAddress, sendingValue]);
  const update = useCallback((index: number, field: 'address' | 'value', value: string) => {
    setTo((prev) => {
      const copy = prev.map((item) => ({ ...item }));
      copy[index][field] = value;
      return copy;
    });
  }, []);
  const setRemainingValue = useCallback((index: number) => {
    if (payAsset == null)
      return;

    setTo((prev) => {
      const copy = prev.map((item) => ({ ...item }));
      let value = payAsset.balance.minus(sendingValue);
      try {
        const numeric = new BigNumber(String(copy[index].value).trim());
        if (numeric.isFinite() && numeric.isPositive())
          value = value.minus(numeric);
      } catch { }
      copy[index].value = value.lt(0) ? '0' : value.toString();
      return copy;
    });
  }, [payAsset, sendingValue]);
  useEffect(() => {
    if (!props.open)
      return;

    setTo([{ address: props.initialAddress || '', value: '' }]);
    setLoading(true);
    (async () => {
      try {
        let assetData = await RPC.fetchAll((offset, count) => RPC.getAccountBalances(ownerAddress, offset, count));
        if (Array.isArray(assetData)) {
          assetData = assetData.sort((a, b) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle));
          assetData = assetData.filter((item) => item.balance?.gt(0));
        } else {
          assetData = [];
        }

        if (assetData.findIndex((x) => new AssetId(x.asset.id).chain == Chain.policy.TOKEN_NAME) == -1) {
          assetData = [{ asset: new AssetId(), balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0) }, ...assetData];
        }

        const next = assetData.map((x) => ({ ...x, contractAddress: Whitelist.contractAddressOf(x.asset) }));
        setAssets(next);
        let preferred = next.findIndex((x) => new AssetId(x.asset.id).chain == Chain.policy.TOKEN_NAME);
        if (props.initialAsset != null) {
          const targeted = next.findIndex((x) => x.asset.id == props.initialAsset!.id);
          if (targeted != -1)
            preferred = targeted;
        }
        setAsset(preferred);
      } catch {
        setAssets([{ asset: new AssetId(), balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0), contractAddress: undefined }]);
        setAsset(0);
      }
      setLoading(false);
    })();
  }, [props.open, props.initialAddress, props.initialAsset, ownerAddress]);
  const submit = useCallback(() => {
    if (error != null || payAsset == null)
      return;

    setSubmitting(true);
    try {
      const transaction = NativeBuilder.transfer(new AssetId(payAsset.asset.id), to);
      props.onOpenChange(false);
      navigate(toApprovePath(transaction, props.back));
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
    }
    setSubmitting(false);
  }, [error, payAsset, to, navigate, props]);
  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Content className="sheet-content" maxWidth="480px">
        <Dialog.Title style={{ fontWeight: 750, fontSize: 16, color: 'var(--text)' }}>
          <Flex align="center" gap="2" wrap="wrap">
            <span>Transfer{ props.initialAddress != null && props.initialAddress.length > 0 ? <> <span className="mono" style={{ fontWeight: 600 }}>{ UiUtil.toAddress(props.initialAddress, 6) }</span></> : null }</span>
            <button type="button" style={{ marginLeft: 'auto', background: 'none', border: 0, padding: 0, font: 'inherit', color: 'var(--info)', cursor: 'pointer' }} onClick={() => {
              props.onOpenChange(false);
              navigate('/approve?back=' + encodeURIComponent(props.back != null && props.back.length > 0 ? props.back : '/account'));
            }}>Approve action</button>
          </Flex>
        </Dialog.Title>
        {
          loading ?
          <Flex justify="center" py="6"><Spinner size="3" /></Flex> :
          <>
            <Select.Root size="3" value={asset.toString()} onValueChange={(value) => setAsset(parseInt(value))}>
              <Select.Trigger variant="surface" placeholder="Select asset" style={{ width: '100%' }}></Select.Trigger>
              <Select.Content variant="soft">
                <Select.Group>
                  {
                    assets.map((item, index) =>
                      <Select.Item key={item.asset.id + '_pay_asset'} value={index.toString()}>
                        <Flex align="center" gap="2">
                          <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                          <Flex gap="2" align="center">
                            <Text size="4">{ UiUtil.toMoney(null, item.balance) }</Text>
                            <AssetName asset={item.asset} size="4" badgeSize={0.8} badgeOffset={4} symbol={true}></AssetName>
                          </Flex>
                        </Flex>
                      </Select.Item>
                    )
                  }
                </Select.Group>
              </Select.Content>
            </Select.Root>
            {
              payAsset != null && to.map((item, index) =>
                <Box mt="4" key={index} className="pay-card">
                  <Tooltip content="Send to tangent address">
                    <TextField.Root className="mono flat-field" aria-label={'Tangent address' + (to.length > 1 ? ' #' + (index + 1) : '')} placeholder={'Tangent address' + (to.length > 1 ? ' #' + (index + 1) : '')} type="text" value={String(item.address)} onChange={(e) => update(index, 'address', e.target.value)} />
                  </Tooltip>
                  <div className="amount-box">
                    <div className="row">
                      <Tooltip content="Payment value received by account">
                        <TextField.Root variant="soft" placeholder="0.0" type="number" value={String(item.value)} onChange={(e) => update(index, 'value', e.target.value)} />
                      </Tooltip>
                      <span className="token-select static">
                        <AssetImage asset={payAsset.asset} iconSize="24px"></AssetImage>
                        { UiUtil.toAssetSymbol(payAsset.asset) }
                      </span>
                    </div>
                    <div className="pct-row">
                      {
                        [25, 50].map((percent) =>
                          <button key={percent} className="pct" onClick={() => update(index, 'value', payAsset.balance.times(percent).dividedBy(100).toString())}>{ percent }%</button>
                        )
                      }
                      <button className="pct hot" onClick={() => setRemainingValue(index)}>Remaining</button>
                      <IconButton2 index={index} total={to.length} onAdd={() => setTo((prev) => [...prev, { address: '', value: '' }])} onRemove={() => setTo((prev) => prev.filter((_, xi) => xi != index))} />
                    </div>
                  </div>
                </Box>
              )
            }
            {
              error != null && to.length > 0 &&
              <div className="callout err" style={{ marginTop: 10 }}>
                <span>{ error }</span>
              </div>
            }
            <Flex direction="column" gap="2" mt="5">
              <Button className="btn-brand btn-block" size="4" disabled={error != null} loading={submitting} onClick={submit}>Review action</Button>
            </Flex>
            <p className="tiny" style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-3)' }}>Next: review fees and submit</p>
          </>
        }
      </Dialog.Content>
    </Dialog.Root>
  );
}
export function SetupDialog(props: { open: boolean, onOpenChange: (open: boolean) => void, blockchains: any[], back?: string }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<SetupSection>('production');
  const [blockProduction, setBlockProduction] = useState<'keep' | 'enable' | 'disable'>('keep');
  const [blockProductionStake, setBlockProductionStake] = useState('');
  const [participation, setParticipation] = useState<'keep' | 'enable' | 'disable'>('keep');
  const [participationStake, setParticipationStake] = useState('');
  const [attestations, setAttestations] = useState<{ asset: AssetId, stake: string, unlock: boolean, minFee: string }[]>([]);
  const [bridges, setBridges] = useState<{ asset: AssetId, securityLevel: string, feeRate: string }[]>([]);
  const [migrations, setMigrations] = useState<{ broadcastHash: string, participant: string }[]>([]);
  const chains = useMemo(() => (props.blockchains || []).filter((x) => x.chain != null && x.chain != Chain.policy.TOKEN_NAME), [props.blockchains]);
  const attestationReservations = useMemo(() => new Set(attestations.map((x) => x.asset.chain || '')), [attestations]);
  const bridgeReservations = useMemo(() => new Set(bridges.map((x) => x.asset.chain || '')), [bridges]);
  const error = useMemo((): string | null => {
    if (blockProduction == 'enable') {
      const numeric = new BigNumber(blockProductionStake.trim());
      if (!numeric.isFinite() || !numeric.gte(0))
        return 'Invalid block production stake value';
    }

    if (participation == 'enable') {
      const numeric = new BigNumber(participationStake.trim());
      if (!numeric.isFinite() || !numeric.gte(0))
        return 'Invalid vault participation stake value';
    }

    for (let i = 0; i < attestations.length; i++) {
      const item = attestations[i];
      if (item.unlock)
        continue;

      const stake = new BigNumber(item.stake.trim());
      if (!stake.isFinite() || !stake.gte(0))
        return `${item.asset.chain} attestation: invalid stake value`;

      if (item.minFee.length > 0) {
        const numeric = new BigNumber(item.minFee.trim());
        if (!numeric.isFinite() || numeric.isNegative())
          return `${item.asset.chain} attestation: invalid min fee value`;
      }
    }

    for (let i = 0; i < bridges.length; i++) {
      const item = bridges[i];
      const numeric = new BigNumber(item.securityLevel.trim());
      if (!numeric.isFinite() || numeric.isNegative() || numeric.integerValue().toString() != numeric.toString() || numeric.lt(Chain.policy.PARTICIPATION_COMMITTEE[0]) || numeric.gt(Chain.policy.PARTICIPATION_COMMITTEE[1]))
        return `${item.asset.chain} vault: invalid security level`;

      const fee = new BigNumber(item.feeRate.trim());
      if (!fee.isFinite() || fee.lte(0))
        return `${item.asset.chain} vault: invalid fee rate`;
    }

    const seen = new Set<string>();
    for (let i = 0; i < migrations.length; i++) {
      const item = migrations[i];
      try {
        const hash = new Uint256(item.broadcastHash);
        if (!hash.gt(0) || seen.has(hash.toHex()))
          throw false;

        seen.add(hash.toHex());
      } catch {
        return `Migration ${i + 1}: invalid transaction hash`;
      }
    }

    return null;
  }, [blockProduction, blockProductionStake, participation, participationStake, attestations, bridges, migrations]);
  const hasChanges = blockProduction != 'keep' || participation != 'keep' || attestations.length > 0 || bridges.length > 0 || migrations.length > 0;
  const counts = useMemo((): Record<SetupSection, number> => ({
    production: blockProduction != 'keep' ? 1 : 0,
    participation: participation != 'keep' ? 1 : 0,
    attestation: attestations.length,
    bridges: bridges.length,
    migrations: migrations.length
  }), [blockProduction, participation, attestations, bridges, migrations]);
  const reset = useCallback(() => {
    setTab('production');
    setBlockProduction('keep');
    setBlockProductionStake('');
    setParticipation('keep');
    setParticipationStake('');
    setAttestations([]);
    setBridges([]);
    setMigrations([]);
  }, []);
  const submit = useCallback(() => {
    if (error != null || !hasChanges)
      return;

    try {
      const transaction = NativeBuilder.setup(new AssetId(), {
        blockProduction: blockProduction != 'keep' ? blockProduction : undefined,
        blockProductionStake,
        bridgeParticipation: participation != 'keep' ? participation : undefined,
        bridgeParticipationStake: participationStake,
        attestations: attestations.map((item) => ({ asset: item.asset, stake: item.unlock ? null : item.stake, minFee: item.minFee })),
        bridges: bridges.map((item) => ({ asset: item.asset, securityLevel: item.securityLevel, feeRate: item.feeRate })),
        migrations
      });

      reset();
      props.onOpenChange(false);
      navigate(toApprovePath(transaction, props.back));
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
    }
  }, [error, hasChanges, props, blockProduction, blockProductionStake, participation, participationStake, attestations, bridges, migrations, navigate, reset]);
  return (
    <Dialog.Root open={props.open} onOpenChange={(open) => { if (!open) reset(); props.onOpenChange(open); }}>
      <Dialog.Content className="sheet-content" maxWidth="480px">
        <Dialog.Title style={{ fontWeight: 750, fontSize: 16, color: 'var(--text)', margin: 0 }}>Modify account data</Dialog.Title>
        <div className="pct-row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
          {
            SETUP_TABS.map((item) =>
              <button key={item.id} className={'pct' + (tab == item.id ? ' hot' : '')} style={{ height: 34 }} onClick={() => setTab(item.id)}>
                { item.label }{ counts[item.id] > 0 ? ' · ' + counts[item.id] : '' }
              </button>
            )
          }
        </div>
        {
          tab == 'production' &&
          <Box mt="4">
            <Select.Root size="3" value={blockProduction} onValueChange={(value) => setBlockProduction(value as any)}>
              <Select.Trigger variant="surface" style={{ width: '100%' }}></Select.Trigger>
              <Select.Content color="gray">
                <Select.Item value="keep" textValue="Keep current state">Keep current block production state</Select.Item>
                <Select.Item value="enable"><Text style={{ color: 'var(--lime-11)' }}>ENABLE</Text> block production</Select.Item>
                <Select.Item value="disable"><Text color="red">DISABLE</Text> block production</Select.Item>
              </Select.Content>
            </Select.Root>
            {
              blockProduction == 'enable' &&
              <Tooltip content="Locking value to activate block production staking">
                <TextField.Root mt="3" variant="surface" size="3" placeholder={'Block production stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={blockProductionStake} onChange={(e) => setBlockProductionStake(e.target.value)} />
              </Tooltip>
            }
          </Box>
        }
        {
          tab == 'participation' &&
          <Box mt="4">
            <Select.Root size="3" value={participation} onValueChange={(value) => setParticipation(value as any)}>
              <Select.Trigger variant="surface" style={{ width: '100%' }}></Select.Trigger>
              <Select.Content color="gray">
                <Select.Item value="keep" textValue="Keep current state">Keep current vault participation state</Select.Item>
                <Select.Item value="enable"><Text style={{ color: 'var(--accent-11)' }}>ENABLE</Text> vault participation</Select.Item>
                <Select.Item value="disable"><Text color="red">DISABLE</Text> vault participation</Select.Item>
              </Select.Content>
            </Select.Root>
            {
              participation == 'enable' &&
              <Tooltip content="Locking value to activate vault participation staking">
                <TextField.Root mt="3" variant="surface" size="3" placeholder={'Vault participation stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={participationStake} onChange={(e) => setParticipationStake(e.target.value)} />
              </Tooltip>
            }
          </Box>
        }
        {
          tab == 'attestation' &&
          <>
            {
              attestations.map((item, index) =>
                <Box mt="4" key={index} className="pay-card setup-card">
                  <Flex align="center" justify="between" style={{ marginBottom: 8 }}>
                    <Flex align="center" gap="2">
                      <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                      <span style={{ fontWeight: 700, fontSize: 14 }}>{ item.asset.chain } attestation</span>
                    </Flex>
                    <IconButton variant="ghost" color="gray" size="1" aria-label={`Cancel ${item.asset.chain} attestation change`} onClick={() => setAttestations((prev) => prev.filter((_, xi) => xi != index))}>
                      <Icon path={mdiClose} size={0.8}></Icon>
                    </IconButton>
                  </Flex>
                  <Tooltip content="Locking value to activate/increase vault attestation staking">
                    <TextField.Root variant="surface" size="3" placeholder={'Attestation stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={item.stake} disabled={item.unlock} onChange={(e) => setAttestations((prev) => prev.map((x, xi) => xi == index ? { ...x, stake: e.target.value } : x))} />
                  </Tooltip>
                  <Tooltip content="Minimal fee value to coordinate a vault (absolute value)">
                    <TextField.Root mt="2" variant="surface" size="3" placeholder="Absolute fee 0.0-∞" type="text" value={item.minFee} onChange={(e) => setAttestations((prev) => prev.map((x, xi) => xi == index ? { ...x, minFee: e.target.value } : x))} />
                  </Tooltip>
                  <Flex align="center" justify="end" mt="2">
                    <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12, fontWeight: 600, color: item.unlock ? 'var(--red-11)' : 'var(--accent-11)', cursor: 'pointer' }}>
                      <input type="checkbox" checked={item.unlock} onChange={(e) => setAttestations((prev) => prev.map((x, xi) => xi == index ? { ...x, unlock: e.target.checked } : x))} />
                      Unlock stake
                    </label>
                  </Flex>
                </Box>
              )
            }
            <Box mt="4">
              <Select.Root size="3" value="" onValueChange={(value) => {
                if (value == null || value.length == 0)
                  return;

                setAttestations((prev) => [...prev, { asset: AssetId.fromHandle(value), stake: '', unlock: false, minFee: '' }]);
              }}>
                <Select.Trigger variant="surface" placeholder="Add attestation stake" style={{ width: '100%' }}></Select.Trigger>
                <Select.Content variant="soft">
                  <Select.Group>
                    {
                      chains.map((item) =>
                        <Select.Item key={item.chain + '_att_select'} value={item.chain} textValue={item.chain} disabled={attestationReservations.has(item.chain)}>
                          <Flex align="center" gap="2">
                            <AssetImage asset={AssetId.fromHandle(item.chain)} size="1" iconSize="24px"></AssetImage>
                            <Text size="2">{ item.chain } attestation change</Text>
                          </Flex>
                        </Select.Item>
                      )
                    }
                  </Select.Group>
                </Select.Content>
              </Select.Root>
            </Box>
          </>
        }
        {
          tab == 'bridges' &&
          <>
            {
              bridges.map((item, index) =>
                <Box mt="4" key={index} className="pay-card setup-card">
                  <Flex align="center" justify="between" style={{ marginBottom: 8 }}>
                    <Flex align="center" gap="2">
                      <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                      <span style={{ fontWeight: 700, fontSize: 14 }}>{ item.asset.chain } vault</span>
                    </Flex>
                    <IconButton variant="ghost" color="gray" size="1" aria-label={`Cancel ${item.asset.chain} vault allocation`} onClick={() => setBridges((prev) => prev.filter((_, xi) => xi != index))}>
                      <Icon path={mdiClose} size={0.8}></Icon>
                    </IconButton>
                  </Flex>
                  <Tooltip content={`Determines how many participants must be present to sign transactions (${Chain.policy.PARTICIPATION_COMMITTEE[0]}-${Chain.policy.PARTICIPATION_COMMITTEE[1]})`}>
                    <TextField.Root variant="surface" size="3" placeholder={`Security level (${Chain.policy.PARTICIPATION_COMMITTEE[0]}-${Chain.policy.PARTICIPATION_COMMITTEE[1]})`} type="text" value={item.securityLevel} onChange={(e) => setBridges((prev) => prev.map((x, xi) => xi == index ? { ...x, securityLevel: e.target.value } : x))} />
                  </Tooltip>
                  <Tooltip content="Fee charged for outgoing txns (absolute value)">
                    <TextField.Root mt="2" variant="surface" size="3" placeholder="Absolute fee 0.0-∞" type="text" value={item.feeRate} onChange={(e) => setBridges((prev) => prev.map((x, xi) => xi == index ? { ...x, feeRate: e.target.value } : x))} />
                  </Tooltip>
                </Box>
              )
            }
            <Box mt="4">
              <Select.Root size="3" value="" onValueChange={(value) => {
                if (value == null || value.length == 0)
                  return;

                setBridges((prev) => [...prev, { asset: AssetId.fromHandle(value), securityLevel: '', feeRate: '' }]);
              }}>
                <Select.Trigger variant="surface" placeholder="Add vault allocation" style={{ width: '100%' }}></Select.Trigger>
                <Select.Content variant="soft">
                  <Select.Group>
                    {
                      chains.map((item) =>
                        <Select.Item key={item.chain + '_br_select'} value={item.chain} textValue={item.chain} disabled={bridgeReservations.has(item.chain)}>
                          <Flex align="center" gap="2">
                            <AssetImage asset={AssetId.fromHandle(item.chain)} size="1" iconSize="24px"></AssetImage>
                            <Text size="2">{ item.chain } vault allocation</Text>
                          </Flex>
                        </Select.Item>
                      )
                    }
                  </Select.Group>
                </Select.Content>
              </Select.Root>
            </Box>
          </>
        }
        {
          tab == 'migrations' &&
          <>
            {
              migrations.map((item, index) =>
                <Box mt="4" key={index} className="pay-card setup-card">
                  <Tooltip content='Transaction hash of "Send transaction" transaction that has cross-chain relay fault and was initiated by this validator'>
                    <TextField.Root variant="surface" size="3" placeholder="Failed transaction hash" type="text" value={item.broadcastHash} onChange={(e) => setMigrations((prev) => prev.map((x, xi) => xi == index ? { ...x, broadcastHash: e.target.value } : x))} />
                  </Tooltip>
                  <Flex gap="2" align="center" mt="2">
                    <Box width="100%">
                      <Tooltip content="Account address of participant that must be replaced (migrated) by new randomly chosen participant">
                        <TextField.Root variant="surface" size="3" className="mono" placeholder="Participant to replace" type="text" value={item.participant} onChange={(e) => setMigrations((prev) => prev.map((x, xi) => xi == index ? { ...x, participant: e.target.value } : x))} />
                      </Tooltip>
                    </Box>
                    <button className="pct" onClick={() => setMigrations((prev) => prev.filter((_, xi) => xi != index))}>Cancel</button>
                  </Flex>
                </Box>
              )
            }
            <Box mt="4">
              <Button variant="surface" color="gray" size="2" style={{ width: '100%' }} onClick={() => setMigrations((prev) => [...prev, { broadcastHash: '', participant: '' }])}>Migrate vault participant</Button>
            </Box>
          </>
        }
        {
          error != null &&
          <div className="callout err" style={{ marginTop: 10 }}>
            <span>{ error }</span>
          </div>
        }
        <Flex direction="column" gap="2" mt="5">
          <Button className="btn-brand btn-block" size="4" disabled={error != null || !hasChanges} onClick={submit}>Review action</Button>
        </Flex>
        <p className="tiny" style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-3)' }}>Next: review fees and submit</p>
      </Dialog.Content>
    </Dialog.Root>
  );
}
export function RouteSenderDialog(props: { open: boolean, onOpenChange: (open: boolean) => void, asset: AssetId | null, bridgeHash: string, back?: string }) {
  const navigate = useNavigate();
  const [address, setAddress] = useState('');
  useEffect(() => {
    if (!props.open)
      setAddress('');
  }, [props.open]);
  const error = useMemo((): string | null => {
    if (props.asset == null)
      return 'Select a network';

    const value = address.trim();
    if (value.length == 0 || Signing.decodeAddress(value) != null)
      return `Type in the ${UiUtil.toAssetSymbol(props.asset)} address you send from`;

    return null;
  }, [props.asset, address]);
  const submit = useCallback(() => {
    if (error != null || props.asset == null)
      return;

    try {
      const transaction = NativeBuilder.route(new AssetId(props.asset.id), props.bridgeHash, address);
      props.onOpenChange(false);
      navigate(toApprovePath(transaction, props.back));
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
    }
  }, [error, props, address, navigate]);
  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Content className="sheet-content" maxWidth="480px">
        <Dialog.Title style={{ fontWeight: 750, fontSize: 16, color: 'var(--text)', margin: 0 }}>Add sender address</Dialog.Title>
        <p className="small" style={{ color: 'var(--text-2)', lineHeight: 1.55, marginTop: 12 }}>Register the <Text weight="bold" style={{ color: 'var(--text)' }}>{ props.asset != null ? UiUtil.toAssetSymbol(props.asset) : '' }</Text> address you will send from. Deposits from anyone else are ignored.</p>
        <div className="field" style={{ marginTop: 16 }}>
          <span className="field-label">{ props.asset?.chain || '' } sender address</span>
          <TextField.Root className="mono" size="3" placeholder={`${props.asset?.chain || ''} sender address`} type="text" value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        {
          error != null && address.trim().length > 0 &&
          <div className="callout err" style={{ marginTop: 10 }}>
            <span>{ error }</span>
          </div>
        }
        <Flex direction="column" gap="2" mt="5">
          <Button className="btn-brand btn-block" size="4" disabled={error != null} onClick={submit}>Review action</Button>
        </Flex>
        <p className="tiny" style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-3)' }}>Next: review and submit · free of charge</p>
      </Dialog.Content>
    </Dialog.Root>
  );
}
export function WithdrawDialog(props: { open: boolean, onOpenChange: (open: boolean) => void, asset: AssetId | null, vault: string, fee: BigNumber | null, balance: BigNumber | null, back?: string }) {
  const navigate = useNavigate();
  const [address, setAddress] = useState('');
  const [value, setValue] = useState('');
  const [feeMode, setFeeMode] = useState<'standard' | 'custom'>('standard');
  const [quote, setQuote] = useState<WithdrawQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const quoteBusy = useRef<boolean>(false);
  const assetChain = props.asset?.chain ?? '';
  const refreshFeeQuote = useCallback(async (retries: number = 0) => {
    if (props.asset == null || quoteBusy.current)
      return;

    quoteBusy.current = true;
    setQuoteLoading(true);
    try {
      let result: any = null;
      for (let attempt = 0; attempt <= retries; attempt++) {
        if (attempt > 0)
          await new Promise((res) => setTimeout(res, 1500));
        result = await RPC.estimateBridgeFee(AssetId.fromHandle(assetChain), value.length > 0 ? value : undefined);
        if (result != null)
          break;
      }
      const tip = toFeeQuantity(result?.tip || 0);
      const available = (result != null && Array.isArray(result.quotes) ? result.quotes : [])
        .map((item: any) => ({ signature: (item.signature || '') as string, fee: toFeeQuantity(item.fee), expiryBlockNumber: toFeeQuantity(item.expiryBlockNumber ?? item.expiry_block_number) }))
        .filter((item: any) => item.signature.length > 0 && item.fee.isFinite() && item.fee.gt(0) && item.expiryBlockNumber.gt(tip));
      available.sort((left: any, right: any) => left.fee.comparedTo(right.fee));
      const best = available.length > 0 ? { chain: assetChain, ...available[Math.floor(available.length / 2)] } : null;
      setQuote(best);
      setFeeMode(best != null ? 'custom' : 'standard');
    } catch {
      setQuote(null);
      setFeeMode('standard');
    } finally {
      setQuoteLoading(false);
      quoteBusy.current = false;
    }
  }, [props.asset, assetChain, value]);
  useEffect(() => {
    if (!props.open) {
      setAddress('');
      setValue('');
      setFeeMode('standard');
      setQuote(null);
      return;
    }

    refreshFeeQuote(2);
  }, [props.open]);
  useEffect(() => {
    if (!props.open || feeMode != 'custom')
      return;

    const handle = setTimeout(() => refreshFeeQuote(1), 700);
    return () => clearTimeout(handle);
  }, [value, props.open, feeMode, refreshFeeQuote]);
  const error = useMemo((): string | null => {
    if (props.asset == null)
      return 'Select an asset to withdraw';

    try {
      if (Signing.decodeAddress(address.trim()) != null || address.length == 0)
        throw false;
    } catch {
      return `Type in the ${Assetlist.toName(AssetId.fromHandle(assetChain))} address to send to`;
    }

    try {
      const numeric = new BigNumber(value.trim());
      if (!numeric.isFinite() || !numeric.isPositive())
        throw false;
    } catch {
      return `Type in the valid ${UiUtil.toAssetSymbol(props.asset)} amount to send`;
    }

    if (feeMode == 'custom' && quote == null)
      return 'No active custom fee quote: refresh the quotes or use the vault fee rate';

    if (props.balance != null) {
      const total = new BigNumber(value.trim()).plus(assetChain == props.asset.chain && feeMode != 'custom' ? BigNumber.max(0, props.fee || new BigNumber(0)) : 0);
      if (total.gt(props.balance))
        return `Sending too much ${UiUtil.toAssetSymbol(props.asset)}`;
    }

    return null;
  }, [props.asset, props.balance, props.fee, address, value, feeMode, quote, assetChain]);
  const submit = useCallback(async () => {
    if (error != null || props.asset == null)
      return;

    try {
      let activeQuote: WithdrawQuote | null = null;
      if (feeMode == 'custom' && quote != null) {
        const tip = toFeeQuantity(await RPC.getBlockTipNumber());
        if (!quote.expiryBlockNumber.gt(tip)) {
          AlertBox.open(AlertType.Error, 'Custom fee quote has expired, refresh the quote or use the vault fee rate');
          return;
        }
        activeQuote = quote;
      }
      const transaction = NativeBuilder.withdraw(new AssetId(props.asset.id), props.vault, address.trim(), value.trim(), activeQuote);
      props.onOpenChange(false);
      navigate(toApprovePath(transaction, props.back));
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
    }
  }, [error, props, feeMode, quote, address, value, navigate]);
  const shownFee = feeMode == 'custom' && quote != null ? quote.fee : BigNumber.max(0, props.fee || new BigNumber(0));
  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Content className="sheet-content" maxWidth="480px">
        <Dialog.Title style={{ fontWeight: 750, fontSize: 16, color: 'var(--text)', margin: 0 }}>Send via network</Dialog.Title>
        <Box mt="4" className="pay-card">
          <Tooltip content={`Send to ${Assetlist.toName(AssetId.fromHandle(assetChain))} address`}>
            <TextField.Root className="mono flat-field" aria-label={`${Assetlist.toName(AssetId.fromHandle(assetChain))} address`} placeholder={`${Assetlist.toName(AssetId.fromHandle(assetChain))} address`} type="text" value={address} onChange={(e) => setAddress(e.target.value)} />
          </Tooltip>
          <div className="amount-box">
            <div className="row">
              <Tooltip content="Payment value received by account">
                <TextField.Root variant="soft" placeholder="0.0" type="number" value={value} onChange={(e) => setValue(e.target.value)} />
              </Tooltip>
              <span className="token-select static">
                { props.asset != null && <AssetImage asset={props.asset} iconSize="24px"></AssetImage> }
                { props.asset != null ? UiUtil.toAssetSymbol(props.asset) : '' }
              </span>
            </div>
            {
              props.balance != null &&
              <div className="pct-row">
                {
                  [25, 50].map((percent) =>
                    <button key={percent} className="pct" onClick={() => setValue(props.balance!.times(percent).dividedBy(100).toString())}>{ percent }%</button>
                  )
                }
                <button className="pct hot" onClick={() => setValue(props.asset != null && props.asset.token == null && feeMode != 'custom' && props.fee != null ? props.balance!.minus(props.fee).toString() : props.balance!.toString())}>Remaining</button>
              </div>
            }
          </div>
        </Box>
        <div style={{ color: 'var(--text-2)', fontSize: '13px', marginTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Tooltip content={feeMode == 'custom' && quote != null ? 'Relayer-quoted network fee, valid until block #' + quote.expiryBlockNumber.toNumber() : 'Fee to be deducted from account balance'}>
            <span>{ feeMode == 'custom' ? 'Network fee' : 'Vault fee' }</span>
          </Tooltip>
          <Flex gap="2" align="center">
            { quoteLoading ? <Spinner size="1" style={{ color: 'var(--text-2)' }} /> : null }
            <span className="mono">{ props.asset != null ? UiUtil.toMoney(AssetId.fromHandle(assetChain), shownFee) : '' }</span>
            <Tooltip content={quote != null ? 'Pay the quoted network fee instead of the vault fee rate' : 'No network fee quote available'}>
              <span style={{ display: 'inline-flex' }}>
                <Switch size="1" checked={feeMode == 'custom'} disabled={quote == null && !quoteLoading} onCheckedChange={(checked) => {
                  setFeeMode(checked ? 'custom' : 'standard');
                  if (checked)
                    refreshFeeQuote();
                }} />
              </span>
            </Tooltip>
          </Flex>
        </div>
        {
          error != null &&
          <div className="callout err" style={{ marginTop: 10 }}>
            <span>{ error }</span>
          </div>
        }
        <Flex direction="column" gap="2" mt="5">
          <Button className="btn-brand btn-block" size="4" disabled={error != null} onClick={submit}>Review action</Button>
        </Flex>
        <p className="tiny" style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-3)' }}>Next: review fees and submit</p>
      </Dialog.Content>
    </Dialog.Root>
  );
}
