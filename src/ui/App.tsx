import { useCallback, useEffect, useState } from 'react';
import { useCurrentAccount } from '@mysten/dapp-kit-react';
import { usePrint } from '../app/mystic.ts';
import { link, readView } from '../app/route.ts';
import { ready, stage } from '../app/stage.ts';
import { depthOf, toStage, useValley } from '../app/valley.ts';
import { useMoney } from '../app/useMoney.ts';
import type { Hover } from '../scene/stage.ts';
import { Block } from './Block.tsx';
import { Freeze } from './Freeze.tsx';
import { amount, span } from './format.ts';
import { Mine } from './Mine.tsx';
import { Story } from './Story.tsx';
import { Wallet } from './Wallet.tsx';

export function App() {
  const [view, setView] = useState(readView);
  const [hover, setHover] = useState<Hover | null>(null);
  const [status, setStatus] = useState('');
  const [acting, setActing] = useState(false);
  const [open, setOpen] = useState(false);
  const [awake, setAwake] = useState(false);
  const [yeti, setYeti] = useState(0);
  const valley = useValley();
  const account = useCurrentAccount();
  const { money, refresh: count } = useMoney(account?.address);
  const { well, ice, refresh, look } = valley;

  useEffect(() => {
    const turn = () => setView(readView());
    window.addEventListener('hashchange', turn);
    ready.then(() => setAwake(true), () => setAwake(true));
    return () => window.removeEventListener('hashchange', turn);
  }, []);

  useEffect(() => {
    if (!stage) return;
    stage.onHover = setHover;
    stage.onPick = (pick) => {
      if (pick) location.hash = pick.staged ? link.freeze() : link.ice(pick.number);
    };
  }, []);

  const shown = view.kind === 'ice' ? ice.find((x) => x.number === view.number) : undefined;
  const print = usePrint(view.kind === 'freeze' ? yeti : (shown?.yeti ?? 0));
  useEffect(() => {
    if (view.kind === 'ice' && !shown && well && view.number <= well.blocks) void look(view.number);
  }, [view, shown, well, look]);

  useEffect(() => {
    if (!awake || !stage) return;
    // the block on show gets a place of its own even when a newer one stands there
    const others = ice.filter((x) => x === shown || !shown || stage!.placeOf(x.number) !== stage!.placeOf(shown.number));
    const place = () => stage!.setBlocks(others.map((x) => toStage(x, Date.now())));
    place();
    const short = shown?.state === 'frozen' && shown.thawsAt - shown.frozenAt < 3_600_000;
    const timer = setInterval(place, short ? 1_000 : 20_000);
    return () => clearInterval(timer);
  }, [awake, ice, shown]);

  useEffect(() => {
    if (awake && well) stage?.setLevel(depthOf(well.water.SUI));
  }, [awake, well]);

  useEffect(() => {
    document.documentElement.dataset.view = view.kind;
    if (!awake || !stage) return;
    if (view.kind === 'freeze') stage.setMode({ kind: 'form' });
    else if (view.kind === 'ice') stage.setMode({ kind: 'block', number: view.number });
    else stage.setMode({ kind: 'story' });
    stage.setWords(shown?.promise ?? '');
  }, [view, awake, shown]);

  /** Shows on the glacier what has just happened on chain, then reads the new numbers. */
  const play = useCallback(
    async (kind: 'freeze' | 'thaw' | 'crack', number: number) => {
      setActing(true);
      if (kind === 'freeze') {
        await Promise.all([refresh(), look(number)]);
        location.hash = link.ice(number);
      }
      const seen = stage && awake ? stage.act(kind, number) : Promise.resolve();
      if (kind !== 'freeze') await Promise.all([refresh(), look(number)]);
      void count();
      await seen;
      setActing(false);
    },
    [awake, count, look, refresh],
  );

  const over = hover && !hover.staged ? ice.find((x) => x.number === hover.number) : undefined;
  const close = () => (location.hash = link.story);

  return (
    <>
      <header className="top">
        <a className="mark" href={link.story} onClick={() => scrollTo({ top: 0 })}>
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M5 4h20l3 3v14c0 1-1 1.6-2 1.6-1.6 0-1.4 2.4-3 2.4-1.8 0-1.4-2-3-2-1.8 0-1 6-3.6 6S14 22 12 22c-1.6 0-1.2 3-3 3-1.6 0-1.4-2.6-3-2.6-1.2 0-2-.6-2-1.8V6z" />
          </svg>
          Icewell
        </a>
        <nav>
          <a href="#how" onClick={(event) => glide(event, 'how')}>How it works</a>
          <a href="#well" onClick={(event) => glide(event, 'well')}>The well</a>
          <a href={link.mine}>My ice</a>
        </nav>
        <Wallet money={money} open={open} setOpen={setOpen} say={setStatus} recount={count} />
      </header>

      <Story well={well} hidden={view.kind !== 'story'} />

      {view.kind === 'freeze' && !acting && (
        <Freeze promise={view.promise} money={money} close={close} connect={() => setOpen(true)} say={setStatus} play={play} recount={count}
          yeti={yeti} setYeti={setYeti} print={print} />
      )}
      {view.kind === 'ice' && !acting && (
        <Block key={view.number} number={view.number} ice={shown} well={well} close={close} connect={() => setOpen(true)} say={setStatus} play={play} />
      )}
      {view.kind === 'mine' && <Mine ice={ice} blocks={well?.blocks ?? 0} close={close} connect={() => setOpen(true)} />}

      {hover && view.kind !== 'freeze' && !acting && (
        <div className="tag" style={{ left: hover.x, top: hover.y }}>
          {over ? (
            <>
              <b>{over.promise || 'No words on this one'}</b>
              <span>
                {amount(over.amount, over.coin)}
                {over.state === 'kept' && ', kept'}
                {over.state === 'cracked' && ', broken'}
                {over.state === 'frozen' && (over.thawsAt > Date.now() ? `, thaws in ${span(over.thawsAt - Date.now())}` : ', ready to thaw')}
              </span>
            </>
          ) : (
            <b>This one is still free. Freeze a promise.</b>
          )}
        </div>
      )}
      <p className="status" role="status" data-on={status ? '' : undefined}>{status}</p>
      {valley.offline && <p className="status low" data-on="">Sui does not answer. Trying again.</p>}
      <div className="veil" data-gone={awake ? '' : undefined} aria-hidden="true" />
    </>
  );
}

function glide(event: React.MouseEvent, id: string) {
  event.preventDefault();
  location.hash = link.story;
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }));
}
