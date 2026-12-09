import { useEffect, useState } from 'react';
import { IconChevron, IconLock, IconRefresh, IconUnlock } from '../components/icons';
import { toast } from '../components/ui';
import { formatMinutes } from '../lib/date';
import { endUnlock, recentLedger, shortcutUrl, spendable, startUnlock, useStore } from '../lib/store';
import type { LedgerEntry } from '../lib/types';

const AMOUNTS = [5, 10, 15, 30];

export function Time({ goSetup }: { goSetup: () => void }) {
  const s = useStore();
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [custom, setCustom] = useState('');
  const [confirmDebt, setConfirmDebt] = useState<number | null>(null);

  useEffect(() => {
    recentLedger(25).then(setLedger);
  }, [s.balance]);

  const avail = spendable();
  const left = s.unlock ? Math.max(0, s.unlock.until - s.now) : 0;

  const go = (url: string) => {
    window.location.href = url;
  };

  const unlock = async (m: number, confirmed = false) => {
    if (!(m > 0)) return;
    if (m > avail + 1e-9) {
      toast(s.settings.maxDebt ? `You can go at most ${s.settings.maxDebt} min into debt.` : 'Not enough time. Practice to earn more.');
      return;
    }
    if (!confirmed && s.balance - m < 0) {
      setConfirmDebt(m);
      return;
    }
    setConfirmDebt(null);
    go(await startUnlock(m));
  };

  const debtUsed = Math.max(0, -s.balance);

  return (
    <div>
      <div className="top"><h1>時間</h1></div>

      <div className="card">
        <div className="balance">
          <div className={`num${s.balance < 0 ? ' debt' : ''}`}>{formatMinutes(s.balance)}</div>
          <div className="muted small">{s.balance < 0 ? 'in debt — practice pays it back first' : 'available'}</div>
        </div>
        {s.settings.maxDebt > 0 && (
          <div style={{ marginTop: 12 }}>
            <div className="spread small muted" style={{ marginBottom: 4 }}>
              <span>Debt</span>
              <span>{Math.round(debtUsed)} / {s.settings.maxDebt} min</span>
            </div>
            <div className="bar"><i style={{ width: `${Math.min(100, (debtUsed / s.settings.maxDebt) * 100)}%` }} /></div>
          </div>
        )}
      </div>

      {s.unlock ? (
        <div className="card">
          <p className="eyebrow" style={{ color: 'var(--green)' }}>Apps open</p>
          <div className="balance" style={{ paddingTop: 0 }}>
            <div className="num" style={{ fontSize: 44 }}>
              {Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}
            </div>
            <div className="muted small">until {new Date(s.unlock.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" style={{ flex: 1 }} onClick={() => go(shortcutUrl(s.unlock!.until))}>
              <IconRefresh /> Resend
            </button>
            <button className="btn dark" style={{ flex: 1 }} onClick={async () => go(await endUnlock())}>
              <IconLock /> Lock
            </button>
          </div>
          <div className="muted small" style={{ marginTop: 8 }}>Locking early gives back the unused whole minutes.</div>
        </div>
      ) : null}

      <div className="card">
        <h3>{s.unlock ? 'Add more time' : 'Unlock apps'}</h3>
        <div className="amounts">
          {AMOUNTS.map((m) => (
            <button key={m} className="btn" disabled={m > avail + 1e-9} onClick={() => unlock(m)}>{m}m</button>
          ))}
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <input
            className="input"
            inputMode="numeric"
            placeholder="Minutes"
            value={custom}
            onChange={(e) => setCustom(e.target.value.replace(/\D/g, ''))}
          />
          <button className="btn primary" onClick={() => unlock(Number(custom))} disabled={!custom}>
            <IconUnlock /> Unlock
          </button>
        </div>
        {confirmDebt !== null && (
          <div className="card" style={{ marginTop: 12, marginBottom: 0, background: 'var(--accent-soft)', borderColor: 'transparent', boxShadow: 'none' }}>
            <p style={{ color: 'var(--ink)', margin: '0 0 10px' }}>
              This puts you {formatMinutes(Math.max(0, confirmDebt - Math.max(0, s.balance)))} into debt. Your next practice pays it back before you earn new time.
            </p>
            <div className="row">
              <button className="btn" style={{ flex: 1 }} onClick={() => setConfirmDebt(null)}>Cancel</button>
              <button className="btn primary" style={{ flex: 1 }} onClick={() => unlock(confirmDebt, true)}>Borrow</button>
            </div>
          </div>
        )}
        <div className="spread" style={{ marginTop: 12 }}>
          <span className="muted small">
            Write ×{s.settings.earnRatio} · Pairs ×{Number((s.settings.earnRatio * 0.5).toFixed(2))}
          </span>
          <button className="pill-link" onClick={goSetup}>
            Setup <IconChevron />
          </button>
        </div>
      </div>

      {ledger.length > 0 && (
        <div className="card" style={{ padding: '10px 16px' }}>
          <h3 style={{ marginTop: 6 }}>History</h3>
          <ul className="list">
            {ledger.map((e) => (
              <li key={e.id}>
                <span className="meta">
                  <div className="small" style={{ fontWeight: 600 }}>{e.note ?? e.kind}</div>
                  <div className="muted small">{new Date(e.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                </span>
                <span style={{ fontWeight: 700, color: e.minutes >= 0 ? 'var(--green)' : 'var(--accent)' }}>
                  {e.minutes >= 0 ? '+' : ''}{formatMinutes(e.minutes)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
