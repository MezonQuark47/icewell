import { bcs } from '@mysten/sui/bcs';
import type { ClientWithCoreApi } from '@mysten/sui/client';
import { deriveObjectID } from '@mysten/sui/utils';
import type { Coin, Deployment } from './deployment.ts';

const over = bcs.struct('Over', { at: bcs.u64(), water: bcs.u64() });

// Field order follows icewell::ice::Ice.
const IceLayout = bcs.struct('Ice', {
  id: bcs.Address,
  number: bcs.u64(),
  maker: bcs.Address,
  receiver: bcs.Address,
  amount: bcs.u64(),
  share_bps: bcs.u64(),
  frozen_at: bcs.u64(),
  thaws_at: bcs.u64(),
  promise: bcs.string(),
  note: bcs.byteVector(),
  yeti: bcs.u64(),
  state: bcs.enum('State', { Frozen: null, Kept: over, Cracked: over }),
  coins: bcs.u64(),
  stake: bcs.option(
    bcs.struct('StakedSui', {
      id: bcs.Address,
      pool: bcs.Address,
      activation_epoch: bcs.u64(),
      principal: bcs.u64(),
    }),
  ),
});

const WellLayout = bcs.struct('Well', {
  id: bcs.Address,
  recipient: bcs.Address,
  blocks: bcs.u64(),
  kept: bcs.u64(),
  cracked: bcs.u64(),
});

export type Ice = {
  id: string;
  number: number;
  coin: Coin;
  maker: string;
  receiver: string;
  amount: bigint;
  shareBps: number;
  frozenAt: number;
  thawsAt: number;
  promise: string;
  note: Uint8Array;
  yeti: number;
  state: 'frozen' | 'kept' | 'cracked';
  /** When it was thawed or cracked, 0 while it is frozen. */
  overAt: number;
  /** What it has given to the well. */
  water: bigint;
  /** Validator pool and first earning epoch, while the coins are staked. */
  stake: { pool: string; activationEpoch: number } | null;
};

export type Well = {
  recipient: string;
  blocks: number;
  kept: number;
  cracked: number;
  water: Record<Coin, bigint>;
};

export const iceAddress = (d: Deployment, number: number) =>
  deriveObjectID(d.well, 'u64', bcs.u64().serialize(number).toBytes());

export function parseIce(d: Deployment, type: string, content: Uint8Array): Ice {
  const raw = IceLayout.parse(content);
  const end = raw.state.Kept ?? raw.state.Cracked;
  return {
    id: raw.id,
    number: Number(raw.number),
    coin: type.includes(`${d.lofi}::lofi::LOFI`) ? 'LOFI' : 'SUI',
    maker: raw.maker,
    receiver: raw.receiver,
    amount: BigInt(raw.amount),
    shareBps: Number(raw.share_bps),
    frozenAt: Number(raw.frozen_at),
    thawsAt: Number(raw.thaws_at),
    promise: raw.promise,
    note: Uint8Array.from(raw.note),
    yeti: Number(raw.yeti),
    state: raw.state.Kept ? 'kept' : raw.state.Cracked ? 'cracked' : 'frozen',
    overAt: Number(end?.at ?? 0),
    water: BigInt(end?.water ?? 0),
    stake: raw.stake && { pool: raw.stake.pool, activationEpoch: Number(raw.stake.activation_epoch) },
  };
}

/** Reads blocks by number. Numbers that do not exist, or hold a coin the page does not know, are left out. */
export async function readIce(client: ClientWithCoreApi, d: Deployment, numbers: number[]) {
  const pages: number[][] = [];
  for (let i = 0; i < numbers.length; i += 50) pages.push(numbers.slice(i, i + 50));
  const known = [`${d.icewell}::ice::Ice<0x2::sui::SUI>`, `${d.icewell}::ice::Ice<${d.lofi}::lofi::LOFI>`]
    .map((type) => type.replace('<0x2::', `<0x${'2'.padStart(64, '0')}::`));
  const found = await Promise.all(
    pages.map((page) =>
      client.core.getObjects({ objectIds: page.map((n) => iceAddress(d, n)), include: { content: true } }),
    ),
  );
  return found
    .flatMap((page) => page.objects)
    .flatMap((object) =>
      object instanceof Error || !known.includes(object.type)
        ? []
        : [parseIce(d, object.type, object.content)],
    );
}

export async function readWell(client: ClientWithCoreApi, d: Deployment): Promise<Well> {
  const [{ object }, sui, lofi] = await Promise.all([
    client.core.getObject({ objectId: d.well, include: { content: true } }),
    readWater(client, d, '0x2::sui::SUI'),
    readWater(client, d, `${d.lofi}::lofi::LOFI`),
  ]);
  const raw = WellLayout.parse(object.content);
  return {
    recipient: raw.recipient,
    blocks: Number(raw.blocks),
    kept: Number(raw.kept),
    cracked: Number(raw.cracked),
    water: { SUI: sui, LOFI: lofi },
  };
}

async function readWater(client: ClientWithCoreApi, d: Deployment, coin: string) {
  const name = { type: `${d.icewell}::well::Water<${coin}>`, bcs: new Uint8Array([0]) };
  try {
    const { dynamicField } = await client.core.getDynamicField({ parentId: d.well, name });
    return BigInt(bcs.u128().parse(dynamicField.value.bcs));
  } catch (error) {
    // The counter of a coin appears with its first drop.
    if (/not.?found|not exist/i.test(String(error))) return 0n;
    throw error;
  }
}
