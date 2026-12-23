import { useEffect, useRef } from 'react';
import { deployment, explorer } from '../app/net.ts';
import { link } from '../app/route.ts';
import { stage } from '../app/stage.ts';
import type { Well } from '../chain/ice.ts';
import { amount, short } from './format.ts';

const IDEAS = ['I won’t sell my LOFI in 2027', 'I’ll run a marathon', 'No cigarettes until summer', 'I’ll ship my game', 'No leverage all year'];

const soft = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export function Story({ well, hidden }: { well: Well | null; hidden: boolean }) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const parts = [...root.current!.querySelectorAll<HTMLElement>('section')];
    const move = () => {
      const tall = innerHeight;
      parts.forEach((part, i) => {
        const { top, height } = part.getBoundingClientRect();
        if (top <= 0.5 && -top < height) stage?.setScroll(i - top / height);
        // each text stands still while its section passes, and is gone before the next one comes
        const come = i === 0 ? 1 : soft((tall * 0.42 - top) / (tall * 0.4));
        const leave = i === parts.length - 1 ? 0 : soft((tall * 1.12 - top - height) / (tall * 0.3));
        part.style.setProperty('--seen', String(come * (1 - leave)));
      });
    };
    move();
    window.addEventListener('scroll', move, { passive: true });
    window.addEventListener('resize', move);
    return () => {
      window.removeEventListener('scroll', move);
      window.removeEventListener('resize', move);
    };
  }, []);

  return (
    <main ref={root} className="story" data-hidden={hidden ? '' : undefined} inert={hidden}>
      <section style={{ height: '135vh' }}>
        <div className="hold hero">
          <div>
            <h1>
              <span>Keep your word</span> <span className="melt">or fill a well.</span>
            </h1>
            <p>
              Freeze SUI or LOFI behind a promise until the day you pick. Keep it, and every coin comes back. Break it,
              and the share you agreed to fills a water well.
            </p>
            <p className="do">
              <a className="button" href={link.freeze()}>Freeze a promise</a>
              <a className="quiet" href="#how" onClick={(event) => {
                event.preventDefault();
                document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' });
              }}>See what happens</a>
            </p>
          </div>
          {well && (
            <dl className="live">
              <div><dt>blocks of ice</dt><dd>{well.blocks}</dd></div>
              <div><dt>promises kept</dt><dd>{well.kept}</dd></div>
              <div><dt>broken</dt><dd>{well.cracked}</dd></div>
              <div><dt>in the well</dt><dd>{amount(well.water.SUI, 'SUI')}</dd></div>
            </dl>
          )}
        </div>
      </section>

      <section id="how" style={{ height: '190vh' }}>
        <div className="hold left">
          <div>
            <h2>Put it on ice</h2>
            <p>
              Pick an amount and a day, and write down what you promise. A yeti falls asleep on your coins. Until that
              day nobody can take them. We can’t either.
            </p>
            <p className="aside">Wipe the frost off with your pointer.</p>
          </div>
        </div>
      </section>

      <section style={{ height: '160vh' }}>
        <div className="hold right">
          <div>
            <h2>Only the meltwater leaves</h2>
            <p>
              From 1 SUI up, frozen coins are staked with a Sui validator. What they earn runs down to the well, drop by
              drop. What you put in stays whole.
            </p>
          </div>
        </div>
      </section>

      <section style={{ height: '210vh' }}>
        <div className="hold right">
          <div>
            <h2>Kept your word?</h2>
            <p>
              On the day, the yeti wakes up and hands back everything you froze. You also get an Ice Age, a badge that
              says how long you held on. It can’t be sold or sent, only earned.
            </p>
          </div>
        </div>
      </section>

      <section style={{ height: '260vh' }}>
        <div className="hold left">
          <div>
            <h2 className="broken">Broke it?</h2>
            <p>
              You can crack your ice on any day. The share you agreed to rushes down to the well, and the rest is back
              in your wallet in the same moment.
            </p>
          </div>
        </div>
      </section>

      <section id="well" style={{ height: '200vh' }}>
        <div className="hold left low">
          <div>
            <h2>Where it goes</h2>
            {well && (
              <dl className="water">
                <div><dt>SUI in the well</dt><dd>{amount(well.water.SUI, 'SUI').replace(' SUI', '')}</dd></div>
                <div><dt>LOFI in the well</dt><dd>{amount(well.water.LOFI, 'LOFI').replace(' LOFI', '')}</dd></div>
              </dl>
            )}
            <p>
              Every drop is paid out to one address the moment it arrives. It was fixed when the well opened, and nobody
              holds a key that could change it
              {well && <>: <a href={explorer('account', well.recipient)} target="_blank" rel="noreferrer">{short(well.recipient)}</a></>}.
            </p>
            <p className="aside">
              This is {deployment.network === 'testnet' ? 'testnet' : 'a test network'}, so the water is not real yet. On
              mainnet the address should belong to the Lofi Foundation, whose mission is clean water, if they want it.
            </p>
          </div>
        </div>
      </section>

      <section style={{ height: '100vh' }}>
        <div className="hold end">
          <div>
            <h2>What will you keep in 2027?</h2>
            <ul className="ideas">
              {IDEAS.map((idea) => <li key={idea}><a href={link.freeze(idea)}>{idea}</a></li>)}
            </ul>
            <p className="do"><a className="button" href={link.freeze()}>Write my own</a></p>
          </div>
          <footer>
            <p>Made for CLAY Hackathon III. Not affiliated with the Lofi Foundation.</p>
            <p>
              <a href="https://youtu.be/KgM1CsOizQc" target="_blank" rel="noreferrer">Film</a>
              <a href={explorer('object', deployment.icewell)} target="_blank" rel="noreferrer">Contract</a>
              <a href="https://github.com/MezonQuark47/icewell" target="_blank" rel="noreferrer">Code</a>
            </p>
          </footer>
        </div>
      </section>
    </main>
  );
}
