import { useEffect, useMemo, useState } from 'react';
import { isValidSuiAddress } from '@mysten/sui/utils';
import { useCurrentAccount } from '@mysten/dapp-kit-react';
import { canSeal, freezeCoins, getLofi, seal } from '../app/actions.ts';
import type { usePrint } from '../app/mystic.ts';
import { faucet } from '../app/net.ts';
import { stage } from '../app/stage.ts';
import { sizeOf } from '../app/valley.ts';
import type { Money } from '../app/useMoney.ts';
import { UNIT, type Coin } from '../chain/deployment.ts';
import { canEarn } from '../chain/moves.ts';
import { amount, bytes, coins, day, moment, parseCoins, share, trouble } from './format.ts';
import { Choice, Panel } from './parts.tsx';

const LONGEST = 280;
const LONGEST_NOTE = 2_000;
const DAY = 86_400_000;
/** Left in the wallet for network fees. */
const FEES = UNIT / 50n;

type When = 'minute' | 'week' | 'month' | 'year' | 'other';

/** These start when the coins go in. The other two are days on the calendar. */
const LENGTHS: Partial<Record<When, number>> = { minute: 60_000, week: 7 * DAY, month: 30 * DAY };

function dayOf(when: When, other: string) {
  const length = LENGTHS[when];
  if (length) return Date.now() + length;
  if (when === 'year') return new Date(2027, 11, 31, 23, 59).getTime();
  return other ? new Date(`${other}T12:00`).getTime() : NaN;
}

export function Freeze({ promise: first, money, close, connect, say, play, recount, yeti, setYeti, print }: {
  promise: string;
  money: Money;
  close: () => void;
  connect: () => void;
  say: (text: string) => void;
  play: (kind: 'freeze', number: number) => Promise<void>;
  recount: () => Promise<void>;
  /** Number of the Mystic Yeti in the ice, 0 for none. */
  yeti: number;
  setYeti: (number: number) => void;
  print: ReturnType<typeof usePrint>;
}) {
  const account = useCurrentAccount();
  const [promise, setPromise] = useState(first);
  const [coin, setCoin] = useState<Coin>('SUI');
  const [typed, setTyped] = useState('1');
  const [when, setWhen] = useState<When>('year');
  const [other, setOther] = useState('');
  const [bps, setBps] = useState('1000');
  const [gift, setGift] = useState(false);
  const [friend, setFriend] = useState('');
  const [mystic, setMystic] = useState(yeti > 0);
  const [sealed, setSealed] = useState(false);
  const [note, setNote] = useState('');
  const [reader, setReader] = useState<'one' | 'all'>('one');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');

  const frozen = parseCoins(typed);
  const until = useMemo(() => dayOf(when, other), [when, other]);
  const size = bytes(promise.trim());
  const pages = bytes(note.trim());
  const cost = frozen === null ? 0n : share(frozen, Number(bps));

  useEffect(() => {
    stage?.setForm(sizeOf(coin, frozen ?? 0n), promise);
  }, [coin, frozen, promise]);

  function problem(thawsAt: number) {
    if (!promise.trim()) return 'Write down what you promise.';
    if (size > LONGEST) return 'The promise is too long for one block of ice.';
    if (sealed && pages > LONGEST_NOTE) return 'The note is too long for one block of ice.';
    if (frozen === null || frozen === 0n) return 'Say how much you want to freeze.';
    if (!Number.isFinite(thawsAt) || thawsAt < Date.now() + 20_000) return 'Pick a day in the future.';
    if (thawsAt > Date.now() + 3_650 * DAY) return 'Ten years is the longest an ice can wait.';
    // coins sent to 0x0 would be gone for good, and the contract would let it happen
    if (gift && (!isValidSuiAddress(friend.trim()) || BigInt(friend.trim()) === 0n)) return 'The address of your friend does not look right.';
    if (money && frozen + (coin === 'SUI' ? FEES : 0n) > money[coin]) return `This wallet holds ${amount(money[coin], coin)}. Leave a little SUI for the network fee.`;
    return '';
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!account) return connect();
    const length = LENGTHS[when];
    const thawsAt = dayOf(when, other);
    const reason = problem(thawsAt);
    setWrong(reason);
    if (reason || frozen === null) return;
    setBusy(true);
    const receiver = gift ? friend.trim() : account.address;
    try {
      let letter = new Uint8Array();
      if (sealed && pages > 0) {
        say('Sealing the note');
        // the moment is part of the seal, so a note can't wait for the wallet like the ice does
        letter = await seal(note.trim(), { opensAt: thawsAt, reader: reader === 'one' ? receiver : null });
      }
      say('Waiting for your wallet');
      const number = await freezeCoins({
        coin,
        amount: frozen,
        receiver,
        shareBps: Number(bps),
        thaws: length ? { after: length } : { at: thawsAt },
        promise: promise.trim(),
        note: letter,
        yeti: print === 'ready' ? yeti : 0,
      });
      setYeti(0);
      say('');
      await play('freeze', number);
    } catch (error) {
      setWrong(trouble(error));
      say('');
      setBusy(false);
    }
  }

  async function sip() {
    if (!account) return connect();
    say('Waiting for your wallet');
    try {
      await getLofi(account.address);
      await recount();
      say('');
    } catch (error) {
      say('');
      setWrong(trouble(error));
    }
  }

  const back = frozen === null ? '' : amount(frozen, coin);
  return (
    <Panel title="Freeze a promise" close={close}>
      <form onSubmit={submit} onChange={() => setWrong('')}>
        <label className="field">
          <span>I promise <small data-full={size > LONGEST ? '' : undefined}>{size > 200 ? `${size} of ${LONGEST}` : ''}</small></span>
          <textarea rows={2} value={promise} onChange={(event) => setPromise(event.target.value)} placeholder="not to sell my LOFI in 2027" autoFocus
            onFocus={(event) => event.target.setSelectionRange(promise.length, promise.length)} />
        </label>

        <div className="field">
          <label htmlFor="much">and I freeze</label>
          <div className="much">
            <input id="much" inputMode="decimal" autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
            <Choice name="coin" label={<span className="unseen">Coin</span>} value={coin} onChange={setCoin}
              options={[{ value: 'SUI', text: 'SUI' }, { value: 'LOFI', text: 'LOFI' }]} />
          </div>
          <p className="hint">
            {account && money ? `You have ${amount(money[coin], coin)}. ` : ''}
            {coin === 'LOFI' && (
              <button type="button" onClick={sip}>Get 1,000 test LOFI</button>
            )}
            {coin === 'SUI' && money && money.SUI < UNIT / 10n && (
              <a href={faucet(account?.address)} target="_blank" rel="noreferrer">Get test SUI</a>
            )}
          </p>
        </div>

        <Choice name="when" label="for" value={when} onChange={setWhen}
          options={[
            { value: 'minute', text: '1 min' },
            { value: 'week', text: '1 week' },
            { value: 'month', text: '30 days' },
            { value: 'year', text: 'until 2028' },
            { value: 'other', text: 'other' },
          ]} />
        {when === 'other' && (
          <input className="day" type="date" aria-label="Day" value={other} min={new Date(Date.now() + DAY).toISOString().slice(0, 10)}
            onChange={(event) => setOther(event.target.value)} />
        )}

        <Choice name="share" label="If I break it, the well gets" value={bps} onChange={setBps}
          options={[{ value: '500', text: '5%' }, { value: '1000', text: '10%' }, { value: '2500', text: '25%' }]} />

        <div className="ticks">
          <label className="tick">
            <input type="checkbox" checked={gift} onChange={(event) => setGift(event.target.checked)} />
            <span>It’s a gift</span>
          </label>
          {canSeal && (
            <label className="tick">
              <input type="checkbox" checked={sealed} onChange={(event) => setSealed(event.target.checked)} />
              <span>Seal a note</span>
            </label>
          )}
          <label className="tick">
            <input type="checkbox" checked={mystic} onChange={(event) => {
              setMystic(event.target.checked);
              if (!event.target.checked) setYeti(0);
            }} />
            <span>Add a Mystic Yeti</span>
          </label>
        </div>
        {gift && (
          <label className="field">
            <span>Who gets the coins on that day</span>
            <input value={friend} onChange={(event) => setFriend(event.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off" autoFocus />
          </label>
        )}

        {mystic && (
          <label className="field">
            <span>
              Its number
              <small data-full={print === 'missing' ? '' : undefined}>
                {print === 'loading' ? 'looking for it' : print === 'missing' ? 'there is none with this number' : ''}
              </small>
            </span>
            <input inputMode="numeric" autoComplete="off" value={yeti || ''} placeholder="1234" autoFocus
              onChange={(event) => setYeti(Number(event.target.value.replace(/\D/g, '').slice(0, 5)))} />
            <span className="hint">Only its picture goes in, the NFT stays with you.</span>
          </label>
        )}

        {sealed && (
          <div className="field">
            <label htmlFor="note">The note <small data-full={pages > LONGEST_NOTE ? '' : undefined}>{pages > 1_500 ? `${pages} of ${LONGEST_NOTE}` : ''}</small></label>
            <textarea id="note" className="small" rows={3} value={note} onChange={(event) => setNote(event.target.value)} autoFocus
              placeholder={gift ? 'Open this when the ice is gone' : 'Dear me, one day later'} />
            <Choice name="reader" label={<span className="unseen">Who can read it</span>} value={reader} onChange={setReader}
              options={[{ value: 'one', text: gift ? 'only they can read it' : 'only I can read it' }, { value: 'all', text: 'everyone can read it' }]} />
            <span className="hint">It is encrypted in your browser and opens on that day, not before.</span>
          </div>
        )}

        <div className="act">
          {frozen !== null && frozen > 0n && (
            <dl className="deal">
              <div>
                <dt>Kept {when === 'minute' ? 'for one minute' : `until ${Number.isFinite(until) ? day(until, 'short') : 'that day'}`}</dt>
                <dd>{back} {gift ? 'goes to them' : 'comes back'}</dd>
              </div>
              <div>
                <dt>Broken before that</dt>
                <dd>{coins(frozen - cost)} back, {coins(cost)} to the well</dd>
              </div>
            </dl>
          )}
          {wrong && <p className="wrong" role="alert">{wrong}</p>}
          <button className="button wide" disabled={busy} title={LENGTHS[when] ? 'The time starts when the coins go in' : Number.isFinite(until) ? moment(until) : undefined}>
            {busy ? 'Freezing' : account ? 'Freeze it' : 'Connect a wallet to freeze it'}
          </button>
          <p className="hint">
            {canEarn(coin, frozen ?? 0n)
              ? 'Staked while frozen. Only the rewards go to the well.'
              : coin === 'SUI' ? 'From 1 SUI up it is also staked for the well.' : 'LOFI can’t be staked, so it just stays frozen.'}
            {gift && ' You can still crack it yourself until the day.'}
          </p>
        </div>
      </form>
    </Panel>
  );
}
