import * as THREE from 'three';

/** Where the visitor has wiped the frost off the ice. It grows back. */
export class Wipe {
  readonly texture: THREE.CanvasTexture;
  private readonly context: CanvasRenderingContext2D;
  private last: { x: number; y: number } | null = null;
  private rest = 0;
  private wet = false;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    this.context = canvas.getContext('2d')!;
    this.context.fillRect(0, 0, 256, 256);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }

  clear() {
    this.context.globalAlpha = 1;
    this.context.fillStyle = '#000';
    this.context.fillRect(0, 0, 256, 256);
    this.texture.needsUpdate = true;
    this.last = null;
  }

  lift() {
    this.last = null;
  }

  /** `u` and `v` run from 0 to 1 over the front of the block, `v` upwards. */
  touch(u: number, v: number, strength = 0.5) {
    const to = { x: u * 256, y: (1 - v) * 256 };
    const from = this.last ?? to;
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8));
    for (let i = 1; i <= steps; i += 1) {
      const x = from.x + ((to.x - from.x) * i) / steps;
      const y = from.y + ((to.y - from.y) * i) / steps;
      const soft = this.context.createRadialGradient(x, y, 4, x, y, 34);
      soft.addColorStop(0, `rgba(255,255,255,${strength})`);
      soft.addColorStop(0.55, `rgba(255,255,255,${strength * 0.55})`);
      soft.addColorStop(1, 'rgba(255,255,255,0)');
      this.context.globalAlpha = 1;
      this.context.fillStyle = soft;
      this.context.fillRect(x - 34, y - 34, 68, 68);
    }
    this.last = to;
    this.wet = true;
    this.texture.needsUpdate = true;
  }

  step(dt: number) {
    if (!this.wet) return;
    this.rest += dt;
    if (this.rest < 0.12) return;
    this.context.globalAlpha = Math.min(1, this.rest * 0.16);
    this.context.fillStyle = '#000';
    this.context.fillRect(0, 0, 256, 256);
    this.rest = 0;
    this.texture.needsUpdate = true;
  }
}

/** The promise as it is carved into the front of the ice. */
export class Words {
  readonly texture: THREE.CanvasTexture;
  private readonly context: CanvasRenderingContext2D;
  private shown = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    this.context = canvas.getContext('2d')!;
    this.context.fillRect(0, 0, 1024, 512);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.anisotropy = 8;
  }

  write(text: string) {
    const words = text.trim().replace(/\s+/g, ' ');
    if (words === this.shown) return;
    this.shown = words;
    const { context } = this;
    context.globalAlpha = 1;
    context.fillStyle = '#000';
    context.fillRect(0, 0, 1024, 512);
    if (words) {
      context.fillStyle = '#fff';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      let size = 118;
      let lines: string[] = [];
      for (; size > 34; size -= 6) {
        context.font = `640 ${size}px "Geologica Variable", sans-serif`;
        lines = this.wrap(words, 940);
        if (lines.length * size * 1.12 < 470 && lines.every((line) => context.measureText(line).width <= 950)) break;
      }
      const top = 256 - ((lines.length - 1) * size * 1.12) / 2;
      lines.forEach((line, i) => context.fillText(line, 512, top + i * size * 1.12));
    }
    this.texture.needsUpdate = true;
  }

  private wrap(text: string, width: number) {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (line && this.context.measureText(longer).width > width) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    lines.push(line);
    return lines;
  }
}

/** A picture as a print with a white rim, in the frame of the sleeping yeti. */
export function makePrint(picture: ImageBitmap) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  // high enough to leave room for the words below it
  c.translate(512, 366);
  c.rotate(-0.05);
  c.shadowColor = 'rgb(4 20 34 / 0.55)';
  c.shadowBlur = 34;
  c.shadowOffsetY = 12;
  c.fillStyle = '#f4f6f4';
  c.fillRect(-270, -274, 540, 560);
  c.shadowColor = 'transparent';
  c.drawImage(picture, -250, -254, 500, 500);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.premultiplyAlpha = true;
  texture.anisotropy = 8;
  return texture;
}
