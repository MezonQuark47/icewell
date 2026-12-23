export type View = { kind: 'story' } | { kind: 'freeze'; promise: string } | { kind: 'mine' } | { kind: 'ice'; number: number };

export const link = {
  story: '#/',
  mine: '#/mine',
  freeze: (promise = '') => `#/freeze${promise ? `/${encodeURIComponent(promise)}` : ''}`,
  ice: (number: number) => `#/ice/${number}`,
};

function plain(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return '';
  }
}

export function readView(): View {
  const [, kind, rest = ''] = location.hash.split('/');
  if (kind === 'freeze') return { kind, promise: plain(rest) };
  if (kind === 'mine') return { kind };
  if (kind === 'ice' && /^\d{1,12}$/.test(rest)) return { kind, number: Number(rest) };
  return { kind: 'story' };
}
