import { useCallback, useEffect, useState } from 'react';
import { coinType, type Coin } from '../chain/deployment.ts';
import { client, deployment } from './net.ts';

export type Money = Record<Coin, bigint> | null;

/** The throwaway wallet of a local network starts empty. */
async function fill(owner: string) {
  const { getFaucetHost, requestSuiFromFaucetV2 } = await import('@mysten/sui/faucet');
  await requestSuiFromFaucetV2({ host: getFaucetHost('localnet'), recipient: owner });
}

/** What a wallet holds. `refresh` after every transaction. */
export function useMoney(owner: string | undefined) {
  const [money, setMoney] = useState<Money>(null);

  const refresh = useCallback(async () => {
    if (!owner) return setMoney(null);
    const read = async (coin: Coin) =>
      BigInt((await client.core.getBalance({ owner, coinType: coinType(deployment, coin) })).balance.balance);
    try {
      const [SUI, LOFI] = await Promise.all([read('SUI'), read('LOFI')]);
      setMoney({ SUI, LOFI });
    } catch (error) {
      console.warn('Balances could not be read', error);
    }
  }, [owner]);

  useEffect(() => {
    void refresh();
    if (owner && deployment.network === 'localnet') fill(owner).then(refresh, (error) => console.warn('The local faucet did not answer', error));
    // people come back from the faucet in another tab
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [owner, refresh]);

  return { money, refresh };
}
