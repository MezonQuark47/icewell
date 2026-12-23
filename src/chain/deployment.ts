export type Deployment = {
  network: 'testnet' | 'localnet';
  rpc: string;
  /** Package of the well, the ice, the notes and the ages. */
  icewell: string;
  well: string;
  /** Package of the test LOFI and the shared tap that hands it out. */
  lofi: string;
  tap: string;
};

export type Coin = 'SUI' | 'LOFI';

export const UNIT = 1_000_000_000n;

export const coinType = (d: Deployment, coin: Coin) =>
  coin === 'SUI' ? '0x2::sui::SUI' : `${d.lofi}::lofi::LOFI`;
