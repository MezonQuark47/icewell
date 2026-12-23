import { useMemo, useState } from 'react';
import { useCurrentAccount } from '@mysten/dapp-kit-react';
import { crackIce, thawIce, unseal } from '../app/actions.ts';
import { card } from '../app/card.ts';
import { deployment, explorer } from '../app/net.ts';
import { link } from '../app/route.ts';
import type { Ice, Well } from '../chain/ice.ts';
import { lockOf } from '../chain/note.ts';
import { amount, coins, day, length, moment, share, short, span, trouble } from './format.ts';
import { Panel, useNow } from './parts.tsx';

export function Block({ number, ice, well, close, connect, say, play }: {
  number: number;
  ice: Ice | undefined;
  well: Well | null;
  close: () => void;
  connect: () => void;
  say: (text: string) => void;
  play: (kind: 'thaw' | 'crack', number: number) => Promise<void>;
}) {
  const now = useNow();
  const account = useCurrentAccount();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const [told, setTold] = useState('');
  const [letter, setLetter] = useState('');
  const [reading, setReading] = useState(false);
  const lock = useMemo(() => (ice?.note.length ? lockOf(deployment, ice.note) : null), [ice?.note]);

  if (!ice) {
    return (
      <Panel title={`Block ${number}`} close={close}>
        <p>{well && number > well.blocks ? 'There is no block with this number yet.' : 'Looking for it.'}</p>
        <a className="button" href={link.freeze()}>Freeze a promise</a>
      </Panel>
    );
  }

  const mine = account?.address === ice.maker;
  const due = now >= ice.thawsAt;
  // a note is sealed before the wallet opens, so its own moment can be some seconds earlier
  const opensAt = Math.max(ice.thawsAt, lock?.opensAt ?? 0);
  const cost = share(ice.amount, ice.shareBps);

  async function act(kind: 'thaw' | 'crack') {
    setBusy(true);
    setWrong('');
    say('Waiting for your wallet');
    try {
      await (kind === 'thaw' ? thawIce(ice!) : crackIce(ice!));
      say('');
      await play(kind, number);
      setSure(false);
    } catch (error) {
      setWrong(trouble(error));
      say('');
    }
    setBusy(false);
  }

  async function read() {
    setReading(true);
    setWrong('');
    try {
      setLetter(await unseal(ice!.note));
    } catch (error) {
      setWrong(trouble(error));
    }
    setReading(false);
  }

  const page = `${location.origin}${location.pathname}${link.ice(number)}`;
  const post = {
    frozen: `I froze ${amount(ice.amount, ice.coin)} behind a promise until ${day(ice.thawsAt)}:\n\n“${ice.promise}”\n\nIf I break it, ${ice.shareBps / 100}% goes to a water well.`,
    kept: `Promise kept, the yeti is awake:\n\n“${ice.promise}”`,
    cracked: `I broke it. ${amount(ice.water, ice.coin)} went to a water well instead:\n\n“${ice.promise}”`,
  }[ice.state];

  async function save() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await card(ice!));
    link.download = `icewell-${number}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }

  async function tell() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': card(ice!) })]);
      setTold('The picture is copied. Paste it into your post.');
    } catch {
      setTold('Save the picture and add it to your post.');
    }
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(post)}&url=${encodeURIComponent(page)}`, '_blank', 'noopener');
  }

  return (
    <Panel title={<>Block {number}</>} close={close}>
      <blockquote>{ice.promise || 'No words on this one.'}</blockquote>

      {ice.state === 'frozen' && (
        <p className="count">
          {due ? 'The day has come.' : <>Thaws in <b>{span(ice.thawsAt - now)}</b></>}
          <small>{moment(ice.thawsAt)}</small>
        </p>
      )}
      {ice.state === 'kept' && (
        <div className="age">
          <img src={`${import.meta.env.BASE_URL}ice-age.jpg`} alt="" width="104" height="104" />
          <p className="count">
            Kept for <b>{length(ice.thawsAt - ice.frozenAt)}</b>
            <small>{mine ? 'You have' : 'Its maker has'} an Ice Age for it, a badge that can’t be sold or sent.</small>
          </p>
        </div>
      )}
      {ice.state === 'cracked' && (
        <p className="count">
          Broken after <b>{length(ice.overAt - ice.frozenAt)}</b>
          <small>{length(ice.thawsAt - ice.overAt)} too early</small>
        </p>
      )}

      <dl className="facts">
        <div><dt>In the ice</dt><dd>{amount(ice.amount, ice.coin)}</dd></div>
        {ice.state === 'frozen' && !due && <div><dt>If broken</dt><dd>{amount(cost, ice.coin)} to the well</dd></div>}
        {ice.state === 'kept' && <div><dt>{ice.receiver === ice.maker ? 'Given back' : 'Handed over'}</dt><dd>{amount(ice.amount, ice.coin)}</dd></div>}
        {ice.state !== 'frozen' && <div><dt>Went to the well</dt><dd>{amount(ice.water, ice.coin)}</dd></div>}
        {ice.state === 'frozen' && <div><dt>Meltwater</dt><dd>{ice.stake ? 'staked, every reward goes to the well' : 'none, it is not staked'}</dd></div>}
        {ice.yeti > 0 && <div><dt>Frozen with it</dt><dd>a picture of Mystic Yeti {ice.yeti}</dd></div>}
        {lock && (
          <div>
            <dt>Sealed note</dt>
            <dd>
              {now < opensAt ? `opens on ${day(opensAt)}` : 'can be opened'},{' '}
              {lock.reader === null ? 'for everyone' : lock.reader === account?.address ? 'only for you' : `only for ${short(lock.reader)}`}
            </dd>
          </div>
        )}
        <div><dt>Made by</dt><dd><a href={explorer('account', ice.maker)} target="_blank" rel="noreferrer">{mine ? 'you' : short(ice.maker)}</a>, {day(ice.frozenAt)}</dd></div>
        {ice.receiver !== ice.maker && (
          <div><dt>For</dt><dd><a href={explorer('account', ice.receiver)} target="_blank" rel="noreferrer">{account?.address === ice.receiver ? 'you' : short(ice.receiver)}</a></dd></div>
        )}
      </dl>

      {letter && <p className="letter">{letter}</p>}
      {!letter && lock && now >= opensAt && (lock.reader === null || lock.reader === account?.address) && (
        <button type="button" className="line" disabled={reading} onClick={read}>{reading ? 'Asking the key servers' : 'Open the note'}</button>
      )}
      {wrong && <p className="wrong" role="alert">{wrong}</p>}

      {ice.state === 'frozen' && due && (
        <>
          <button type="button" className="button wide" disabled={busy} onClick={() => (account ? act('thaw') : connect())}>
            {busy ? 'Thawing' : account ? 'Wake the yeti' : 'Connect a wallet to wake the yeti'}
          </button>
          <p className="hint">Anybody can do this. The coins only go to {ice.receiver === ice.maker ? 'the one who promised' : 'the one they are for'}.</p>
        </>
      )}
      {ice.state === 'frozen' && !due && mine && !sure && (
        <button type="button" className="line" onClick={() => setSure(true)}>I can’t keep it</button>
      )}
      {ice.state === 'frozen' && !due && mine && sure && (
        <div className="sure">
          <p>
            Crack it now and {coins(ice.amount - cost)} {ice.coin} {ice.amount - cost === ice.amount ? '' : 'comes back to you'}. {amount(cost, ice.coin)} goes
            to the well for good.
          </p>
          <div>
            <button type="button" className="button" disabled={busy} onClick={() => act('crack')}>{busy ? 'Cracking' : 'Crack it'}</button>
            <button type="button" className="line" disabled={busy} onClick={() => setSure(false)}>Keep waiting</button>
          </div>
        </div>
      )}

      {(ice.state !== 'frozen' || !mine) && !(ice.state === 'frozen' && due) && (
        <a className="button wide" href={link.freeze()}>{mine ? 'Freeze the next one' : 'Freeze your own promise'}</a>
      )}

      <p className="pass">
        {mine && <button type="button" onClick={tell}>Post it on X</button>}
        {mine && <button type="button" onClick={save}>Save the picture</button>}
        <button type="button" onClick={() => navigator.clipboard.writeText(page).then(() => setTold('The link is copied.'))}>Copy the link</button>
        <a href={explorer('object', ice.id)} target="_blank" rel="noreferrer">On chain</a>
      </p>
      <p className="hint" role="status">{told}</p>
    </Panel>
  );
}
