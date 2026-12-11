import { useEffect, useState, type ReactNode } from 'react';
import { loadBeesData, type BeesEntry } from '../lib/bees';
import { getStrokes } from '../lib/kanjivg';
import { loadKanjiData, type KanjiInfo } from '../lib/kanjidata';
import { loadSimilarData, type SimilarMap } from '../lib/similar';
import type { KanjiStrokes } from '../lib/types';

export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        {children}
      </div>
    </div>
  );
}

let toastSet: ((m: string | null) => void) | null = null;
export const toast = (m: string) => toastSet?.(m);

export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    toastSet = setMsg;
    return () => void (toastSet = null);
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  return msg ? <div className="toast">{msg}</div> : null;
}

/** Loads stroke data for a list of characters. `undefined` = loading, `null` = unavailable. */
export function useStrokes(chars: string[]) {
  const key = chars.join('');
  const [map, setMap] = useState<Record<string, KanjiStrokes | null | undefined>>({});
  useEffect(() => {
    let live = true;
    setMap({});
    Promise.all(chars.map(async (c) => [c, await getStrokes(c)] as const)).then((entries) => {
      if (live) setMap(Object.fromEntries(entries));
    });
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return map;
}

export function useKanjiData() {
  const [data, setData] = useState<Map<string, KanjiInfo> | null>(null);
  useEffect(() => {
    loadKanjiData().then(setData).catch(() => setData(new Map()));
  }, []);
  return data;
}

export function useSimilarData() {
  const [data, setData] = useState<SimilarMap | null>(null);
  useEffect(() => {
    loadSimilarData().then(setData).catch(() => setData(new Map()));
  }, []);
  return data;
}

export function useBeesData() {
  const [data, setData] = useState<Map<string, BeesEntry> | null>(null);
  useEffect(() => {
    loadBeesData().then(setData).catch(() => setData(new Map()));
  }, []);
  return data;
}

let activeUtterance: SpeechSynthesisUtterance | null = null;

export function cancelSpeech() {
  try {
    const synth = window.speechSynthesis;
    if (synth && (synth.speaking || synth.pending)) synth.cancel();
  } catch {
    /* speech not available */
  }
  activeUtterance = null;
}

export function speak(text: string) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    if (synth.speaking || synth.pending) synth.cancel();
    if (synth.paused) synth.resume();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    const v = synth.getVoices().find((x) => x.lang.startsWith('ja'));
    if (v) u.voice = v;
    u.rate = 0.9;
    activeUtterance = u;
    u.onend = u.onerror = () => {
      if (activeUtterance === u) activeUtterance = null;
    };
    synth.speak(u);
  } catch {
    /* speech not available */
  }
}

export function Stepper({ value, onChange, min, max, step = 1, format }: {
  value: number; onChange: (v: number) => void; min: number; max: number; step?: number; format?: (v: number) => string;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 100) / 100));
  return (
    <div className="stepper">
      <button className="btn sm" onClick={() => onChange(clamp(value - step))} disabled={value <= min}>−</button>
      <span className="val">{format ? format(value) : value}</span>
      <button className="btn sm" onClick={() => onChange(clamp(value + step))} disabled={value >= max}>+</button>
    </div>
  );
}
