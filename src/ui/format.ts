import { UNIT } from '../chain/deployment.ts';

/** Base units as a readable number. Very small amounts of SUI are shown in MIST by `amount`. */
export function coins(base: bigint, digits = 4) {
  const whole = base / UNIT;
  const rest = (base % UNIT).toString().padStart(9, '0').slice(0, digits).replace(/0+$/, '');
  return `${whole.toLocaleString('en-US')}${rest ? `.${rest}` : ''}`;
}

export function amount(base: bigint, coin: string) {
  if (coin === 'SUI' && base > 0n && base < UNIT / 10_000n) return `${base.toLocaleString('en-US')} MIST`;
  return `${coins(base)} ${coin}`;
}

/** Reads what somebody typed, null when it is not an amount. */
export function parseCoins(text: string): bigint | null {
  const match = /^(\d{1,9})?(?:[.,](\d{0,9}))?$/.exec(text.trim());
  if (!match || (!match[1] && !match[2])) return null;
  return BigInt(match[1] ?? 0) * UNIT + BigInt((match[2] ?? '').padEnd(9, '0'));
}

export const share = (base: bigint, bps: number) => (base * BigInt(bps)) / 10_000n;

export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export const bytes = (text: string) => new TextEncoder().encode(text).length;

export const day = (time: number, month: 'long' | 'short' = 'long') =>
  new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month, year: 'numeric' });

export const moment = (time: number) =>
  `${day(time)}, ${new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;

export function span(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 60) return `${days} days`;
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min ${seconds % 60} s`;
  return `${seconds} s`;
}

/** The length of a promise in its biggest unit. */
export function length(ms: number) {
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return say(Math.round(ms / 1000), 'second');
  if (minutes < 120) return say(minutes, 'minute');
  if (minutes < 2 * 1_440) return say(Math.round(minutes / 60), 'hour');
  return say(Math.round(minutes / 1_440), 'day');
}

/** What went wrong, in words. The contract's own messages are already readable. */
export function trouble(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  if (/reject|denied|cancel|closed/i.test(text)) return 'Nothing was sent, the wallet was closed.';
  if (/insufficient|no valid gas|gas.*(balance|coin)|not enough/i.test(text)) return 'There is not enough in this wallet for the amount and the network fee.';
  if (/not have access|NoAccess/i.test(text)) return 'The key servers say that it is too early. Try again in a minute.';
  const said = /(The (?:share|promise|sealed|day|coins)[^'"]*?\.|There is nothing to freeze\.|Only the maker[^'"]*?\.|This ice has already[^'"]*?\.)/.exec(text);
  return said?.[1] ?? text.slice(0, 200);
}
