import { useEffect, useState } from 'react';
import { useCurrentAccount } from '@mysten/dapp-kit-react';
import { link } from '../app/route.ts';
import { olderIce } from '../app/valley.ts';
import type { Ice } from '../chain/ice.ts';
import { amount, span } from './format.ts';
import { Panel, useNow } from './parts.tsx';

export function Mine({ ice, blocks, close, connect }: {
  ice: Ice[];
  /** How many there are in all. */
  blocks: number;
  close: () => void;
  connect: () => void;
}) {
  const now = useNow();
  const account = useCurrentAccount();
  const [older, setOlder] = useState<Ice[]>([]);
  const me = account?.address;

  useEffect(() => {
    if (me) olderIce(blocks).then(setOlder, (error) => console.warn('Older blocks could not be read', error));
  }, [me, blocks]);

  if (!me) {
    return (
      <Panel title="My ice" close={close}>
        <p>Connect a wallet to see the promises you made and the gifts that wait for you.</p>
        <button type="button" className="button" onClick={connect}>Connect a wallet</button>
      </Panel>
    );
  }
  const all = new Map([...older, ...ice].map((x) => [x.number, x]));
  const mine = [...all.values()].filter((x) => x.maker === me || x.receiver === me).sort((a, b) => b.number - a.number);
  return (
    <Panel title="My ice" close={close}>
      {mine.length === 0 ? (
        <>
          <p>Nothing of yours is in the ice yet.</p>
          <a className="button" href={link.freeze()}>Freeze a promise</a>
        </>
      ) : (
        <ul className="mine">
          {mine.map((x) => (
            <li key={x.number}>
              <a href={link.ice(x.number)}>
                <b>{x.promise || `Block ${x.number}`}</b>
                <span>
                  {amount(x.amount, x.coin)}
                  {x.maker !== me && ', a gift for you'}
                </span>
                <em data-state={x.state === 'frozen' && now >= x.thawsAt ? 'due' : x.state}>
                  {x.state === 'kept' ? 'kept' : x.state === 'cracked' ? 'broken' : now >= x.thawsAt ? 'ready to thaw' : span(x.thawsAt - now)}
                </em>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
