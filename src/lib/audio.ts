// Plays Anki's own recordings (served by the KanjiLock server from collection.media) and
// falls back to the system voice when there's no recording or it can't be loaded.
//
// Uses HTML5 <audio> started synchronously inside the user's tap, with pre-fetched Blob URLs:
// - Never touches AudioContext or navigator.audioSession, so iOS won't pause other apps'
//   music/video while browsing or writing — only when the user actually taps Play.
// - HTML5 <audio> plays even with the iPhone silent switch on and doesn't suffer from
//   WebKit's AudioContext "interrupted"/silent-after-backgrounding state.
import { cancelSpeech, speak } from '../components/ui';
import type { Item } from './types';

export const mediaUrl = (file: string) => new URL(`api/media/${encodeURIComponent(file)}`, document.baseURI).toString();

const MAX_BLOBS = 150;
// 'missing' marks a definite 404/400 so tapping falls back to TTS synchronously inside the tap.
const ready = new Map<string, string | 'missing'>();
const inflight = new Map<string, Promise<string | 'missing' | null>>();

let currentAudio: HTMLAudioElement | null = null;
let seq = 0;

function remember(file: string, value: string | 'missing') {
  const prev = ready.get(file);
  if (prev && prev !== 'missing' && prev !== value) URL.revokeObjectURL(prev);
  ready.delete(file);
  ready.set(file, value);
  if (ready.size > MAX_BLOBS) {
    for (const [k, v] of ready) {
      if (v !== 'missing' && v === currentAudio?.src) continue;
      ready.delete(k);
      if (v !== 'missing') URL.revokeObjectURL(v);
      if (ready.size <= MAX_BLOBS) break;
    }
  }
}

/** Pre-fetches audio bytes via fetch() only (no AudioContext / <audio> / audioSession). */
function preload(file: string): Promise<string | 'missing' | null> {
  const cached = ready.get(file);
  if (cached) return Promise.resolve(cached);
  let p = inflight.get(file);
  if (!p) {
    p = fetch(mediaUrl(file))
      .then(async (r) => {
        if (r.status === 404 || r.status === 400) return 'missing' as const;
        if (!r.ok || !r.headers.get('content-type')?.startsWith('audio/')) return null;
        const blob = await r.blob();
        return blob.size ? URL.createObjectURL(blob) : null;
      })
      .catch(() => null)
      .then((res) => {
        inflight.delete(file);
        if (res) remember(file, res);
        return res;
      });
    inflight.set(file, p);
  }
  return p;
}

/** Warms the clips for upcoming words. */
export function preloadAudio(items: Iterable<Item>) {
  for (const i of items) {
    if (i.audio) void preload(i.audio);
    if (i.sentenceAudio) void preload(i.sentenceAudio);
  }
}

function release(el: HTMLAudioElement) {
  el.onended = null;
  el.onerror = null;
  el.pause();
  el.removeAttribute('src');
  el.load();
}

function stopAudio() {
  if (!currentAudio) return;
  const el = currentAudio;
  currentAudio = null;
  release(el);
}

function play(file: string | undefined, fallbackText: string) {
  const token = ++seq;
  stopAudio();
  cancelSpeech();
  if (!file) {
    speak(fallbackText);
    return;
  }
  const cached = ready.get(file);
  if (cached === 'missing') {
    speak(fallbackText);
    return;
  }

  const el = new Audio(cached ?? mediaUrl(file));
  currentAudio = el;

  const cleanup = () => {
    if (currentAudio === el) {
      currentAudio = null;
      release(el);
    }
  };

  let fellBack = false;
  const fallback = () => {
    if (fellBack) return;
    fellBack = true;
    cleanup();
    if (token === seq) speak(fallbackText);
  };

  el.onended = cleanup;
  el.onerror = () => {
    if (cached) {
      ready.delete(file);
      URL.revokeObjectURL(cached);
    }
    fallback();
  };

  // Start synchronously inside the tap so iOS always allows playback.
  void el.play().catch((err: unknown) => {
    if (token !== seq || (err instanceof DOMException && err.name === 'AbortError')) return;
    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      cleanup();
      return;
    }
    fallback();
  });

  if (!cached && !inflight.has(file)) void preload(file);
}

export const playWord = (item: Item) => play(item.audio, item.reading || item.text);
export const playSentence = (item: Item) => item.sentence && play(item.sentenceAudio, item.sentence);
