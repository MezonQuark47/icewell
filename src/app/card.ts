import type { Ice } from '../chain/ice.ts';
import { amount, day, length } from '../ui/format.ts';
import { stage } from './stage.ts';

const WIDE = 1600;
const HIGH = 900;
const LEFT = 92;

function lines(c: CanvasRenderingContext2D, text: string, width: number) {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (line && c.measureText(longer).width > width) {
      out.push(line);
      line = word;
    } else line = longer;
  }
  return [...out, line];
}

/** A block of ice as a picture to share. It is made from what is on the screen. */
export async function card(ice: Ice): Promise<Blob> {
  const canvas = stage ? stage.photo(WIDE, HIGH, 0.42) : Object.assign(document.createElement('canvas'), { width: WIDE, height: HIGH });
  const c = canvas.getContext('2d')!;
  const dark = c.createLinearGradient(0, 0, WIDE * 0.66, 0);
  dark.addColorStop(0, 'rgb(6 18 28 / 0.90)');
  dark.addColorStop(0.55, 'rgb(6 18 28 / 0.62)');
  dark.addColorStop(1, 'rgb(6 18 28 / 0)');
  c.fillStyle = dark;
  c.fillRect(0, 0, WIDE, HIGH);

  await Promise.all([document.fonts.load('80px "Climate Crisis Variable"'), document.fonts.load('300 50px "Geologica Variable"')]);
  c.fillStyle = '#f3f8fa';
  c.font = '34px "Climate Crisis Variable"';
  c.fillText('Icewell', LEFT, 118);

  const [head, foot] = {
    frozen: [`On ice until ${day(ice.thawsAt)}`, `${amount(ice.amount, ice.coin)} frozen. ${ice.shareBps / 100}% goes to a water well if\u00a0I\u00a0break\u00a0it.`],
    kept: ['I kept my word', `${length(ice.thawsAt - ice.frozenAt)} on ice, and ${ice.receiver === ice.maker ? `all of my ${amount(ice.amount, ice.coin)} came back` : `all ${amount(ice.amount, ice.coin)} went to a friend`}.`],
    cracked: ['I broke it', `${amount(ice.water, ice.coin)} went to a water well instead.`],
  }[ice.state] as [string, string];

  c.font = '74px "Climate Crisis Variable"';
  const title = lines(c, head, 690);
  c.font = '300 44px "Geologica Variable"';
  const words = lines(c, `“${ice.promise}”`, 640).slice(0, 5);
  let y = 470 - (title.length * 82 + words.length * 56) / 2;
  c.font = '74px "Climate Crisis Variable"';
  for (const line of title) c.fillText(line, LEFT, (y += 82));
  y += 22;
  c.font = '300 44px "Geologica Variable"';
  for (const line of words) c.fillText(line, LEFT, (y += 56));

  c.fillStyle = '#a9dcec';
  c.font = '420 28px "Geologica Variable"';
  lines(c, foot, 620).forEach((line, i, all) => c.fillText(line, LEFT, HIGH - 84 - (all.length - 1 - i) * 38));

  return new Promise((done, fail) => {
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('The picture could not be made.'))), 'image/png');
  });
}
