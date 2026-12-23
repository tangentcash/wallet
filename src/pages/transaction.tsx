import { useNavigate, useParams } from "react-router";
import { useEffectAsync } from "../core/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Box, Button, IconButton } from "@radix-ui/themes";
import { EventResolver, RPC, type SummaryState } from "tangentsdk/rpc";
import { UiUtil } from "tangentsdk/ui";
import { AssetId, ByteUtil, Chain, Hashing } from "tangentsdk/algorithm";
import { AppData, usePageTitle, useSsrPageMeta, type SsrPage } from "../core/app";
import { tipNumber } from "../core/utils";
import { mdiAlertCircleOutline, mdiArrowLeftBoldCircleOutline } from "@mdi/js";
import { TransactionView, isPreattestationRecord, toTransactionLabel } from "../components/transaction";
import type { ReceiptRecord, TxRecord } from "../core/types";
import Icon from "../components/icon";
import BigNumber from "bignumber.js";

type TransactionTarget = { transaction: TxRecord, receipt?: ReceiptRecord | null, state?: SummaryState };
type SubtransactionEntry = { action: TxRecord, receipt?: ReceiptRecord | null };
type RawEventRecord = { event: BigNumber, args: unknown[] };

function toSubtransactionReceipt(data: TransactionTarget, subtransaction: SubtransactionEntry): ReceiptRecord | null {
  if (subtransaction.receipt != null)
    return subtransaction.receipt;
  const receipts = data.state?.receipts;
  if (receipts == null || data.receipt == null)
    return null;
  const hash = String(subtransaction.action.hash).toLowerCase();
  const key = Object.keys(receipts).find((key) => key.toLowerCase() == hash);
  if (key == null)
    return null;
  return { ...data.receipt, relative_gas_use: receipts[key].relativeGasUse };
}
export default function TransactionPage() {
  const params = useParams();
  const navigate = useNavigate();
  const [targets, setTargets] = useState<TransactionTarget[] | null>((AppData.ssr?.targets as TransactionTarget[] | undefined) ?? null);
  const [timeoutId, setTimeoutId] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(AppData.ssr?.targets == null);
  const target = targets != null && targets.length > 0 ? targets[0] : null;
  usePageTitle((target != null ? toTransactionLabel(target.transaction, UiUtil.toTransactionType(target.transaction.type ?? '')) : 'Transaction') + (params.id != null ? ' ' + UiUtil.toAddress(params.id, 12) : ''));
  const fetchTransaction = useCallback(async () => {
    try {
      if (!params.id)
        throw false;

      let results: TransactionTarget[] | null = null;
      try {
        results = await RPC.getTransactionsByHash(params.id, 2);
        if (results == null || results.length == 0)
          throw false;
      } catch {
        try {
          results = await RPC.getTransactionsByHash(ByteUtil.uint8ArrayToHexString(Hashing.hash256(ByteUtil.byteStringToUint8Array(params.id))), 2);
          if (results == null || results.length == 0)
            throw false;
        } catch {
          let result = await RPC.getMempoolTransactionByHash(params.id).catch(() => null);
          if (!result) {
            const preattestations = await RPC.getMempoolPreattestations(0, 1, { addresses: [], transactionId: params.id });
            const record = Array.isArray(preattestations) ? preattestations.find((x: unknown) => isPreattestationRecord(x)) : null;
            if (record == null)
              throw false;

            const asset = new AssetId(record.asset?.id || undefined);
            results = [{
              transaction: {
                hash: null,
                type: 'attestate',
                nonce: 0,
                asset: {
                  id: asset.id,
                  chain: asset.chain || Chain.policy.TOKEN_NAME,
                  token: asset.token,
                  checksum: asset.checksum
                },
                gas_limit: new BigNumber(0),
                commitments: record.signers != null && record.signers.length > 0 ? { [record.transaction_id]: record.signers } : {},
                proof: record
              }
            }];
          } else {
            results = [result];
          }
        }
      }

      for (let i = 0; i < results.length; i++) {
        const result = results[i];
        if (!result.transaction) {
          const bare = result as unknown as TxRecord;
          results[i] = { transaction: bare };
        } else {
          result.state = EventResolver.calculateSummaryState(result.receipt?.events as RawEventRecord[] | undefined);
        }
      }

      await AppData.sync();
      setTargets(results);
    } catch {
      setTargets(null);
    }
    setTimeoutId(setTimeout(() => fetchTransaction(), Chain.policy.BLOCK_TIME * 3) as any);
  }, [params.id]);
  const seeded = useRef<boolean>(AppData.ssr?.targets != null);
  useEffectAsync(async () => {
    if (seeded.current) {
      seeded.current = false;
      setLoading(false);
      return;
    }
    setLoading(true);
    await fetchTransaction();
    setLoading(false);
  }, [fetchTransaction]);
  useEffect(() => {
    return () => {
      if (timeoutId != null) {
        clearTimeout(timeoutId);
      }
    }
  }, [timeoutId]);

  if (targets != null) {
    const ownerAddress = AppData.getWalletAddress() || '';
    const headStatus = targets.length == 1 ? (() => {
      const { transaction, receipt } = targets[0];
      if (receipt == null) return <span className="badge warn">IN MEMPOOL</span>;
      if (!receipt.successful || !!transaction.error || (transaction.proof != null && !transaction.proof.success)) return <span className="badge err">REVERTED</span>;
      const delta = receipt.block_number != null && AppData.tip != null ? AppData.tip.minus(receipt.block_number) : null;
      return delta == null ? <span className="badge ok">FINALIZED</span> : <span className={'badge ' + (delta.plus(1).gt(2) ? 'ok' : 'warn')}>{ UiUtil.toCount('confirmation', delta.plus(1)).toUpperCase() }</span>;
    })() : null;
    return (
      <Box className="fx-in">
        <div className="page-head" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <IconButton variant="ghost" size="3" color="gray" aria-label="Back" onClick={() => navigate(-1)}>
              <Icon path={mdiArrowLeftBoldCircleOutline} size={1.2}></Icon>
            </IconButton>
            <div className="page-title" style={{ fontSize: 20 }}>{ targets.length > 1 ? 'Group of transactions' : 'Transaction' }</div>
          </div>
        { headStatus }
        </div>
        {
          targets.map((data, index) => {
            const subtransactions = Array.isArray(data.transaction.transactions) ? data.transaction.transactions as SubtransactionEntry[] : [];
            return (
              <Box key={data.transaction.hash} mt={index > 0 ? '6' : undefined}>
                <TransactionView variant="full" ownerAddress={ownerAddress} transaction={data.transaction} receipt={data.receipt} state={data.state}></TransactionView>
                {
                  subtransactions.map((subtransaction, subIndex) =>
                    <Box mt="5" key={subtransaction.action.hash + subIndex.toString()}>
                      <div className="card-title" style={{ marginBottom: 10 }}>Internal transaction { subIndex + 1 } of { subtransactions.length }</div>
                      <TransactionView variant="full" ownerAddress={ownerAddress} transaction={subtransaction.action} receipt={toSubtransactionReceipt(data, subtransaction)} state={EventResolver.calculateSummaryState(subtransaction.receipt?.events as RawEventRecord[] | undefined)}></TransactionView>
                    </Box>
                  )
                }
              </Box>
            )
          })
        }
      </Box>
    )
  } else if (loading) {
    return (
      <Box>
        <div className="card">
          <div className="skel" style={{ height: 120 }}></div>
          <div className="skel" style={{ height: 200, marginTop: 14 }}></div>
        </div>
      </Box>
    )
  } else {
    return (
      <Box className="fx-in">
        <div className="page-head" style={{ marginBottom: 12 }}>
          <div className="page-title" style={{ fontSize: 20 }}>Transaction</div>
          <span className="badge err">NOT FOUND</span>
        </div>
        <div className="callout err">
          <Icon path={mdiAlertCircleOutline} size={1}></Icon>
          <span><b>{ UiUtil.toAddress(params.id || '') }</b> isn't on this network.</span>
        </div>
        <div className="card" style={{ marginTop: 12 }}>
          <div className="tiny dim" style={{ lineHeight: 1.7 }}>
            1. The hash may be mistyped or from a different network.<br></br>
            2. The transaction might not have been broadcast yet.<br></br>
            3. The node may still be synchronizing this block.<br></br>
            4. Cross-chain transactions show up only after confirmed finality on the source chain.<br></br>
            5. If it still does not show up after 1 hour then this transaction either got dropped or was not sent.
          </div>
        </div>
        <Button className="btn-soft btn-block" style={{ marginTop: 12 }} onClick={() => navigate('/explorer')}>Back to explorer</Button>
      </Box>
    )
  }
}


export const ssr: SsrPage = {
  async load(params) {
    const [targets, tip] = await Promise.all([
      RPC.getTransactionsByHash(params.id || '', 2).catch(() => null),
      tipNumber().catch(() => 0)
    ]);
    if (!Array.isArray(targets) || targets.length == 0)
      return null;
    return {
      tip: tip > 0 ? tip : null,
      targets: targets.map((target) => target?.transaction != null
        ? { ...target, state: EventResolver.calculateSummaryState(target.receipt?.events) }
        : target)
    };
  },
  meta(params, data) {
    const rawTargets = data?.targets;
    const targets = Array.isArray(rawTargets)
      ? rawTargets as { transaction?: { hash?: string, type?: string | number } }[]
      : null;
    const tx = targets?.[0]?.transaction;
    if (tx == null)
      return useSsrPageMeta({ title: 'Transaction Not Found', description: 'The requested transaction does not exist on the Tangent blockchain.', robots: 'noindex,nofollow', notFound: true, canonical: null });

    const hash = typeof tx.hash == 'string' ? tx.hash : params.id ?? '';
    const label = toTransactionLabel(tx, UiUtil.toTransactionType(tx.type ?? ''));
    const short = UiUtil.toAddress(hash, 12);
    return useSsrPageMeta({
      title: label + ' ' + short,
      description: `${label} ${short} on the Tangent blockchain: check status, inputs, outputs, fees and receipt events on Tangent.`,
      canonical: '/transaction/' + hash,
      robots: 'noindex',
      image: null
    });
  }
};
