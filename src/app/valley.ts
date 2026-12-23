import { useCallback, useEffect, useRef, useState } from 'react';
import { UNIT } from '../chain/deployment.ts';
import { readIce, readWell, type Ice, type Well } from '../chain/ice.ts';
import type { StageBlock } from '../scene/stage.ts';
import { client, deployment } from './net.ts';

/** As many blocks as the valley has room for, twice over. */
const NEWEST = 140;
/** How many more are searched for the blocks of one wallet. */
const OLDER = 2_000;
const EVERY = 6_000;

export type Valley = {
  well: Well | null;
  ice: Ice[];
  offline: boolean;
  refresh: () => Promise<void>;
  /** Reads one block again, also one that is too old for the list. */
  look: (number: number) => Promise<Ice | null>;
};

export function useValley(): Valley {
  const [well, setWell] = useState<Well | null>(null);
  const [ice, setIce] = useState<Ice[]>([]);
  const [offline, setOffline] = useState(false);
  const seen = useRef('');

  const refresh = useCallback(async () => {
    try {
      const now = await readWell(client, deployment);
      const mark = `${now.blocks} ${now.kept} ${now.cracked}`;
      if (mark !== seen.current) {
        setIce(await readIce(client, deployment, back(now.blocks, NEWEST)));
        seen.current = mark;
      }
      setWell(now);
      setOffline(false);
    } catch (error) {
      console.warn('The valley could not be read', error);
      setOffline(true);
    }
  }, []);

  const look = useCallback(async (number: number) => {
    const [found] = await readIce(client, deployment, [number]);
    if (found) setIce((old) => (old.some((x) => x.number === number) ? old.map((x) => (x.number === number ? found : x)) : [...old, found]));
    return found ?? null;
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, EVERY);
    return () => clearInterval(timer);
  }, [refresh]);

  return { well, ice, offline, refresh, look };
}

/** Up to `count` block numbers, from `last` down. */
const back = (last: number, count: number) => Array.from({ length: Math.max(0, Math.min(last, count)) }, (_, i) => last - i);

/** The blocks that are too old for the valley. */
export const olderIce = (blocks: number) => readIce(client, deployment, back(blocks - NEWEST, OLDER));

/** SUI amounts and LOFI amounts share one scale of sizes: a thousand LOFI look like one SUI. */
export function sizeOf(coin: Ice['coin'], amount: bigint) {
  const units = Number(amount) / Number(UNIT) / (coin === 'LOFI' ? 1_000 : 1);
  return Math.min(1.42, Math.max(0.84, 1.02 + 0.16 * Math.log10(Math.max(units, 0.001))));
}

export function toStage(ice: Ice, now: number): StageBlock {
  const whole = ice.thawsAt - ice.frozenAt;
  return {
    number: ice.number,
    state: ice.state,
    size: sizeOf(ice.coin, ice.amount),
    progress: Math.min(1, Math.max(0, (now - ice.frozenAt) / whole)),
    due: ice.state === 'frozen' && now >= ice.thawsAt,
    earning: ice.stake !== null,
  };
}

/** Water in the well as a share of its depth. Every sixth of it is ten times more than the one below. */
export const depthOf = (water: bigint) => Math.min(1, Math.log10(1 + Number(water) / 1e6) / 6);
