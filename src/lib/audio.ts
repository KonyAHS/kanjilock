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

/**
 * Unlocks Web Audio. iOS only allows this inside a real user activation (pointerup, touchend,
 * click, keydown; pointerdown and touchstart don't count), and only reliably once something
 * has actually been started, so it also plays one silent sample.
 */
let unlocked = false;
function unlock() {
  try {
    const c = context();
    if (c.state !== 'running') void c.resume().catch(() => {});
    if (!unlocked) {
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, 22050);
      src.connect(c.destination);
      src.start(0);
      unlocked = true;
    }
  } catch {
    /* no Web Audio */
  }
}

// Any tap unlocks audio for later.
if (typeof window !== 'undefined') {
  for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(ev, unlock, { passive: true, capture: true });
  }
  // Coming back to the app can leave the context suspended or "interrupted" (iOS).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') unlocked = false;
  });
}

/** Resumes the context, giving up after a moment (resume() can hang outside a gesture on iOS). */
async function running(c: AudioContext) {
  if (c.state === 'running') return true;
  await Promise.race([c.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
  return (c.state as string) === 'running';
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
  if (!file) return speak(fallbackText);
  // Usually still inside the tap here: resume now, before waiting for the clip.
  unlock();
  const buf = await load(file);
  if (token !== seq) return; // something else was played meanwhile
  if (!buf) return speak(fallbackText);
  const c = context();
  if (!(await running(c))) {
    if (token !== seq) return;
    // Web Audio is still locked: try a plain <audio> element (served from the cache), then the voice.
    const ok = await new Audio(mediaUrl(file)).play().then(() => true, () => false);
    if (!ok && token === seq) speak(fallbackText);
    return;
  }
  if (token !== seq) return;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(c.destination);
  src.start();
  playing = src;
}

export const playWord = (item: Item) => play(item.audio, item.reading || item.text);
export const playSentence = (item: Item) => item.sentence && play(item.sentenceAudio, item.sentence);
