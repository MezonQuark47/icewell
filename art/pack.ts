// Turns the renders into the files the page loads. Needs ffmpeg.
// node art/pack.ts <folder with the yeti pictures> <folder with the valley>
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [sprites, valley] = process.argv.slice(2);
if (!sprites || !valley) throw new Error('usage: node art/pack.ts <sprites> <valley>');
const out = join(import.meta.dirname, '..', 'public');
mkdirSync(out, { recursive: true });

function webp(inputs: string[], filter: string, name: string, quality: number) {
  const files = inputs.flatMap((file) => ['-i', join(sprites!, file)]);
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', ...files, '-filter_complex', filter, '-frames:v', '1',
    '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', join(out, name),
  ]);
}

function sheet(files: string[], columns: number, size: number, name: string, quality: number) {
  const parts = files.map((_, i) => `[${i}]format=rgba,scale=${size}:${size}:flags=lanczos[p${i}]`);
  const places = files.map((_, i) => `${(i % columns) * size}_${Math.floor(i / columns) * size}`);
  const joined = files.map((_, i) => `[p${i}]`).join('');
  webp(files, `${parts.join(';')};${joined}xstack=inputs=${files.length}:layout=${places.join('|')}:fill=0x00000000`, name, quality);
}

const wake = (i: number) => `wake-${String(i).padStart(2, '0')}.png`;

webp(['sleep.png'], 'format=rgba', 'yeti-asleep.webp', 88);
webp(['sleep-depth.png'], 'scale=512:512:flags=lanczos', 'yeti-depth.webp', 90);
sheet([0, 1, 2, 3].map((k) => `crowd-${k}.png`), 2, 512, 'yeti-crowd.webp', 86);
sheet([10, 12, 14, 16, 18, 20, 22, 23].map(wake), 4, 384, 'yeti-waving.webp', 84);
sheet(Array.from({ length: 24 }, (_, i) => wake(i)), 6, 640, 'yeti-waking.webp', 82);
for (const name of ['valley.bin', 'well.bin', 'range.webp', 'sky-small.webp', 'floor.webp', 'glacier.webp', 'well.webp']) {
  copyFileSync(join(valley, name), join(out, name));
}
for (const name of ['yeti-asleep', 'yeti-depth', 'yeti-crowd', 'yeti-waving', 'yeti-waking', 'range', 'floor', 'glacier', 'well']) {
  console.log(name, Math.round(statSync(join(out, `${name}.webp`)).size / 1024), 'KB');
}
