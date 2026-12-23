import { Transaction } from '@mysten/sui/transactions';
import { coinType, UNIT, type Coin, type Deployment } from './deployment.ts';
import type { Ice } from './ice.ts';

export type Terms = {
  coin: Coin;
  amount: bigint;
  receiver: string;
  shareBps: number;
  thawsAt: number;
  promise: string;
  /** Sealed bytes, empty for none. */
  note: Uint8Array;
  yeti: number;
};

/** The network does not take stakes below 1 SUI. */
export const canEarn = (coin: Coin, amount: bigint) => coin === 'SUI' && amount >= UNIT;

export function freeze(d: Deployment, terms: Terms, validator: string) {
  const tx = new Transaction();
  const agreed = tx.moveCall({
    target: `${d.icewell}::ice::terms`,
    arguments: [
      tx.pure.address(terms.receiver),
      tx.pure.u64(terms.shareBps),
      tx.pure.u64(terms.thawsAt),
      tx.pure.string(terms.promise),
      tx.pure.vector('u8', terms.note),
      tx.pure.u64(terms.yeti),
    ],
  });
  const type = coinType(d, terms.coin);
  const coin = tx.coin({ type, balance: terms.amount });
  if (canEarn(terms.coin, terms.amount)) {
    tx.moveCall({
      target: `${d.icewell}::ice::freeze_sui`,
      arguments: [tx.object(d.well), tx.object('0x5'), coin, tx.pure.address(validator), agreed],
    });
  } else {
    tx.moveCall({
      target: `${d.icewell}::ice::freeze_coin`,
      typeArguments: [type],
      arguments: [tx.object(d.well), coin, agreed],
    });
  }
  return tx;
}

export const thaw = (d: Deployment, ice: Ice) => finish(d, ice, 'thaw');

export const crack = (d: Deployment, ice: Ice) => finish(d, ice, 'crack');

function finish(d: Deployment, ice: Ice, how: 'thaw' | 'crack') {
  const tx = new Transaction();
  if (ice.stake) {
    tx.moveCall({
      target: `${d.icewell}::ice::${how}_staked`,
      arguments: [tx.object(ice.id), tx.object(d.well), tx.object('0x5')],
    });
  } else {
    tx.moveCall({
      target: `${d.icewell}::ice::${how}`,
      typeArguments: [coinType(d, ice.coin)],
      arguments: [tx.object(ice.id), tx.object(d.well)],
    });
  }
  return tx;
}

/** 1,000 test LOFI from the tap. */
export function sipLofi(d: Deployment, to: string) {
  const tx = new Transaction();
  const coin = tx.moveCall({ target: `${d.lofi}::lofi::sip`, arguments: [tx.object(d.tap)] });
  tx.transferObjects([coin], to);
  return tx;
}
