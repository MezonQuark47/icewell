import { Stage } from '../scene/stage.ts';

function open() {
  try {
    return new Stage(document.querySelector<HTMLCanvasElement>('#valley')!);
  } catch (error) {
    // No WebGL. The page works without the valley, over a still picture of it.
    console.warn('The valley cannot be drawn here', error);
    return null;
  }
}

export const stage = open();
if (import.meta.env.DEV) Object.assign(window, { stage });

export const ready = stage ? stage.load(import.meta.env.BASE_URL).then(() => stage.start()) : Promise.reject(new Error('no WebGL'));
ready.catch(() => document.documentElement.classList.add('flat'));
