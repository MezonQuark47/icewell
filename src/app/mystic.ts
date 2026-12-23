import { bcs } from '@mysten/sui/bcs';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { useEffect, useState } from 'react';
import { stage } from './stage.ts';

// The pictures of the Mystic Yeti collection are the files of its website, which is an object on Sui mainnet.
const SITE = '0x0abaa30149b5bd2e84a4e47f2a8f3596003f54606ecb99259e1ede6a645b8a96';
const PATH = '0x26eb7ee8688da02c5f671679524e379f0b837a12f1d1d799f255b7eea260ad27::site::ResourcePath';
const WALRUS = 'https://aggregator.walrus-mainnet.walrus.space/v1/blobs/by-quilt-patch-id/';

const Resource = bcs.struct('Resource', {
  path: bcs.string(),
  headers: bcs.vector(bcs.struct('Header', { key: bcs.string(), value: bcs.string() })),
  blob: bcs.fixedArray(32, bcs.u8()),
});

let mainnet: SuiGrpcClient | null = null;

/** Address of the picture of one Mystic Yeti. */
async function mysticPicture(number: number) {
  mainnet ??= new SuiGrpcClient({ network: 'mainnet', baseUrl: 'https://fullnode.mainnet.sui.io:443' });
  const { dynamicField } = await mainnet.core.getDynamicField({
    parentId: SITE,
    name: { type: PATH, bcs: bcs.string().serialize(`/images/${number}.png`).toBytes() },
  });
  const { headers, blob } = Resource.parse(dynamicField.value.bcs);
  const patch = headers.find(({ key }) => key === 'x-wal-quilt-patch-internal-id')?.value;
  if (!patch) throw new Error(`Mystic Yeti ${number} has no picture.`);
  const inner = patch.replace(/^0x/, '').match(/../g)!.map((pair) => parseInt(pair, 16));
  const id = btoa(String.fromCharCode(...blob, ...inner)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return WALRUS + id;
}

async function load(number: number) {
  const response = await fetch(await mysticPicture(number));
  if (!response.ok) throw new Error(`Walrus answered ${response.status}.`);
  return createImageBitmap(await response.blob(), { resizeWidth: 580, resizeHeight: 580, resizeQuality: 'high' });
}

const loaded = new Map<number, Promise<ImageBitmap>>();

/** Puts a Mystic Yeti into the block in focus, 0 for none. */
export function usePrint(number: number) {
  const [state, setState] = useState<'none' | 'loading' | 'ready' | 'missing'>('none');
  useEffect(() => {
    if (!number) {
      setState('none');
      return;
    }
    let wanted = true;
    setState('loading');
    const timer = setTimeout(() => {
      if (!loaded.has(number)) loaded.set(number, load(number));
      loaded.get(number)!.then(
        (picture) => {
          if (!wanted) return;
          stage?.setPrint(picture);
          setState('ready');
        },
        (error) => {
          console.warn(`Mystic Yeti ${number} could not be read`, error);
          loaded.delete(number);
          if (wanted) setState('missing');
        },
      );
    }, 300);
    return () => {
      wanted = false;
      clearTimeout(timer);
      stage?.setPrint(null);
    };
  }, [number]);
  return state;
}
