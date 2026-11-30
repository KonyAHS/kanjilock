import { useEffect, useState } from 'react';
import { IconBook, IconClock, IconGear, IconToday } from './components/icons';
import { ToastHost } from './components/ui';
import { autoSync } from './lib/ankiServer';
import { loadKanjiData } from './lib/kanjidata';
import { planDay, reviewAhead } from './lib/scheduler';
import { getState, init, today, useStore } from './lib/store';
import type { Item } from './lib/types';
import { Home } from './screens/Home';
import { Library } from './screens/Library';
import { Session } from './screens/Session';
import { Settings } from './screens/Settings';
import { Time } from './screens/Time';

type Tab = 'home' | 'library' | 'time' | 'settings';

const TABS: { id: Tab; label: string; icon: () => JSX.Element }[] = [
  { id: 'home', label: 'Today', icon: IconToday },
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

export function App() {
  const s = useStore();
  const [tab, setTab] = useState<Tab>('home');
  const [session, setSession] = useState<{ items: Item[]; title: string; n: number; drill?: boolean } | null>(null);

  useEffect(() => {
    Promise.all([loadKanjiData().catch(() => null), init()]).then(() => autoSync());
    const onVisible = () => document.visibilityState === 'visible' && getState().ready && autoSync();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, session]);

  if (!s.ready) return <div className="app"><div className="empty"><span className="jp">字</span></div></div>;

  const start = (items: Item[], title: string, drill = false) => items.length && setSession({ items, title, drill, n: Date.now() });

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
          <Home start={start} goLibrary={() => setTab('library')} goTime={() => setTab('time')} goSettings={() => setTab('settings')} />
        )}
        {tab === 'library' && <Library start={start} />}
        {tab === 'time' && <Time goSetup={() => { location.hash = 'lock-setup'; setTab('settings'); }} />}
        {tab === 'settings' && <Settings />}
      </div>
      <nav className="tabbar">
        <div className="tabbar-inner">
          {TABS.map((t) => (
            <button key={t.id} className={`tab${tab === t.id ? ' on' : ''}`} onClick={() => setTab(t.id)}>
              <t.icon />
              {t.label}
            </button>
          ))}
        </div>
      </nav>
      <ToastHost />
    </>
  );
}
