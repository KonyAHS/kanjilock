import { useCallback, useEffect, useState } from 'react';
import { IconBook, IconClock, IconGear, IconNote, IconToday } from './components/icons';
import { ToastHost } from './components/ui';
import { autoSync } from './lib/ankiServer';
import { loadKanjiData } from './lib/kanjidata';
import { syncReminders } from './lib/push';
import { planDay, reviewAhead } from './lib/scheduler';
import {
  analyzeDeckLookAlikes,
  fallbackLookAlikePairs,
  loadSimilarData,
  similarData,
  type LookAlikePair,
} from './lib/similar';
import { getState, init, today, useStore } from './lib/store';
import type { Item } from './lib/types';
import { Home } from './screens/Home';
import { Learned, practiceItem } from './screens/Learned';
import { Library } from './screens/Library';
import { LookAlikeSession } from './screens/LookAlikeSession';
import { Session } from './screens/Session';
import { Settings } from './screens/Settings';
import { Time } from './screens/Time';

type Tab = 'home' | 'learned' | 'library' | 'time' | 'settings';

const TABS: { id: Tab; label: string; icon: () => JSX.Element }[] = [
  { id: 'home', label: 'Today', icon: IconToday },
  { id: 'learned', label: 'Learned', icon: IconNote },
  { id: 'library', label: 'Kanji', icon: IconBook },
  { id: 'time', label: 'Time', icon: IconClock },
  { id: 'settings', label: 'Settings', icon: IconGear },
];

/** Next batch for "Keep practicing": remaining due words first, then review ahead. */
function nextBatch(): Item[] {
  const s = getState();
  const t = today();
  const plan = planDay(s.items.values(), t, s.settings.dailyCount);
  const due = [...plan.core, ...plan.more].map((c) => c.item);
  if (due.length) return due.slice(0, s.settings.dailyCount);
  return reviewAhead(s.items.values(), t, s.settings.dailyCount);
}

/** Next batch of look-alike pairs for "Practice more pairs". */
function nextLookAlikeBatch(): { pairs: LookAlikePair[]; kanjiWords: Map<string, Item[]> } | null {
  const sim = similarData();
  if (!sim) return null;
  const s = getState();
  const t = today();
  const size = Math.max(4, s.settings.dailyCount);
  const analysis = analyzeDeckLookAlikes(s.items.values(), sim, s.mixups, t);
  const pairs = analysis.pairs.length
    ? analysis.pairs.slice(0, size)
    : fallbackLookAlikePairs(sim, null, s.mixups, t, size);
  return pairs.length ? { pairs, kanjiWords: analysis.kanjiWords } : null;
}

export function App() {
  const s = useStore();
  const [tab, setTab] = useState<Tab>('home');
  const [session, setSession] = useState<{ items: Item[]; title: string; n: number; drill?: boolean } | null>(null);
  const [lookAlike, setLookAlike] = useState<{
    pairs: LookAlikePair[];
    kanjiWords: Map<string, Item[]>;
    title: string;
    n: number;
  } | null>(null);
  const [noteChar, setNoteChar] = useState<string | null>(null);
  const clearNoteChar = useCallback(() => setNoteChar(null), []);

  // A tapped reminder opens its kanji: via the URL when the app wasn't running, or a message when it was.
  useEffect(() => {
    const open = (key: string) => {
      if (!key) return;
      // An open writing session stays; the kanji shows once it's closed.
      setTab('learned');
      setNoteChar(key);
    };
    const m = location.hash.match(/^#note=(.+)$/);
    if (m) {
      open(decodeURIComponent(m[1]));
      history.replaceState(null, '', location.pathname + location.search);
    }
    const onMsg = (e: MessageEvent) => e.data?.type === 'open-note' && open(String(e.data.key ?? ''));
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    Promise.all([loadKanjiData().catch(() => null), loadSimilarData().catch(() => null), init()]).then(() => {
      autoSync();
      syncReminders(5000);
    });
    const onVisible = () => document.visibilityState === 'visible' && getState().ready && autoSync();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, session, lookAlike]);

  if (!s.ready) return <div className="app"><div className="empty"><span className="jp">字</span></div></div>;

  const start = (items: Item[], title: string, drill = false) => {
    if (!items.length) return;
    setLookAlike(null);
    setSession({ items, title, drill, n: Date.now() });
  };

  const startLookAlikes = (pairs: LookAlikePair[], kanjiWords: Map<string, Item[]>, title: string) => {
    if (!pairs.length) return;
    setSession(null);
    setLookAlike({ pairs, kanjiWords, title, n: Date.now() });
  };

  if (lookAlike) {
    const more = nextLookAlikeBatch();
    return (
      <>
        <LookAlikeSession
          key={lookAlike.n}
          pairs={lookAlike.pairs}
          kanjiWords={lookAlike.kanjiWords}
          title={lookAlike.title}
          onExit={() => setLookAlike(null)}
          onMore={more ? () => {
            const b = nextLookAlikeBatch();
            if (b) startLookAlikes(b.pairs, b.kanjiWords, 'Look-alikes');
          } : undefined}
          onWriteMissed={(chars) => start(chars.map((c) => practiceItem(c, true)), 'Mixed-up kanji', true)}
        />
        <ToastHost />
      </>
    );
  }

  if (session) {
    const more = nextBatch();
    return (
      <>
        <Session
          key={session.n}
          items={session.items}
          title={session.title}
          drill={session.drill}
          onExit={() => setSession(null)}
          onMore={more.length ? () => start(nextBatch(), 'Extra practice') : undefined}
        />
        <ToastHost />
      </>
    );
  }

  return (
    <>
      <div className="app">
        {tab === 'home' && (
          <Home
            start={start}
            startLookAlikes={startLookAlikes}
            goLibrary={() => setTab('library')}
            goTime={() => setTab('time')}
            goSettings={() => setTab('settings')}
          />
        )}
        {tab === 'learned' && <Learned start={start} openChar={noteChar} onOpened={clearNoteChar} />}
        {tab === 'library' && <Library start={start} />}
        {tab === 'time' && <Time goSetup={() => { location.hash = 'lock-setup'; setTab('settings'); }} />}
        {tab === 'settings' && <Settings />}
      </div>
      <nav className="tabbar">
        <div className="tabbar-inner">
          {TABS.map((t) => (
            <button key={t.id} className={`tab${tab === t.id ? ' on' : ''}`} onClick={() => setTab(t.id)}>
              <span className="tab-ico"><t.icon /></span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </nav>
      <ToastHost />
    </>
  );
}
