// Plays Anki's own recordings (served by the KanjiLock server from collection.media) and
// falls back to the system voice when there's no recording or it can't be loaded.
//
// Web Audio rather than <audio>: iOS only lets media start inside a tap, but a resumed
// AudioContext can play later, e.g. after the clip has been fetched or when a word is graded.
import { speak } from '../components/ui';
import type { Item } from './types';

let ctx: AudioContext | null = null;
function context() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    // Play even with the ring/silent switch on, like the system voice does.
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    ctx = new AC();
  }
  return ctx;
}

// Any tap unlocks audio for later.
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => {
    try {
      const c = context();
      if (c.state !== 'running') void c.resume();
    } catch {
      /* no Web Audio */
    }
  }, { passive: true, capture: true });
}

export const mediaUrl = (file: string) => new URL(`api/media/${encodeURIComponent(file)}`, document.baseURI).toString();

const buffers = new Map<string, Promise<AudioBuffer | null>>();

function load(file: string) {
  let p = buffers.get(file);
  if (!p) {
    p = fetch(mediaUrl(file))
      .then((r) => (r.ok && r.headers.get('content-type')?.startsWith('audio/') ? r.arrayBuffer() : null))
      .then((b) => (b ? context().decodeAudioData(b) : null))
      .catch(() => null);
    buffers.set(file, p);
    // Don't remember failures (e.g. offline): try again next time.
    p.then((b) => b || buffers.delete(file));
  }
  return p;
}

/** Warms the clips for upcoming words. */
export function preloadAudio(items: Iterable<Item>) {
  for (const i of items) {
    if (i.audio) void load(i.audio);
    if (i.sentenceAudio) void load(i.sentenceAudio);
  }
}

let playing: AudioBufferSourceNode | null = null;
let seq = 0;

async function play(file: string | undefined, fallbackText: string) {
  const token = ++seq;
  try {
    playing?.stop();
  } catch {
    /* already stopped */
  }
  playing = null;
  window.speechSynthesis?.cancel();
  const buf = file ? await load(file) : null;
  if (token !== seq) return; // something else was played meanwhile
  if (!buf) return speak(fallbackText);
  const c = context();
  if (c.state !== 'running') await c.resume().catch(() => {});
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(c.destination);
  src.start();
  playing = src;
}

export const playWord = (item: Item) => play(item.audio, item.reading || item.text);
export const playSentence = (item: Item) => item.sentence && play(item.sentenceAudio, item.sentence);
