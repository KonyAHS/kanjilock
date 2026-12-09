import { useEffect, useRef, useState } from 'react';
import { Stepper, toast } from '../components/ui';
import { loadKanjiData } from '../lib/kanjidata';
import { cachedChars, prefetchChars } from '../lib/kanjivg';
import { disableReminders, enableReminders, pushSupported, sendTestReminder, syncReminders } from '../lib/push';
import { exportBackup, importBackup, prefetchUpcoming, updateSettings, useStore } from '../lib/store';
import type { Settings as SettingsT } from '../lib/types';
import { AnkiImport } from './AnkiImport';

export function Settings() {
  const { settings: s } = useStore();
  const [cached, setCached] = useState<number | null>(null);
  const [dl, setDl] = useState<string | null>(null);
  const backupRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    cachedChars().then((c) => setCached(c.size));
  }, [dl]);

  useEffect(() => {
    if (location.hash === '#lock-setup') document.getElementById('lock-setup')?.scrollIntoView();
  }, []);

  const downloadJoyo = async () => {
    const data = await loadKanjiData();
    const chars = [...data.values()].filter((k) => k.grade >= 1 && k.grade <= 8).map((k) => k.char);
    setDl('Starting…');
    const r = await prefetchChars(chars, (d, t) => setDl(`${d} / ${t}`));
    setDl(null);
    toast(r.fetched ? `Saved ${r.fetched} kanji` : 'Everything was already saved');
  };

  const backup = async () => {
    const blob = await exportBackup();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kanjilock-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div>
      <div className="top"><h1>設定</h1></div>

      <div className="card">
        <h2>Anki</h2>
        <AnkiImport />
      </div>

      <div className="card">
        <h2>Practice</h2>
        <Row label="Words per day" hint="Size of today's set">
          <Stepper value={s.dailyCount} min={1} max={30} onChange={(v) => updateSettings({ dailyCount: v })} />
        </Row>
        <Row label="Mistakes allowed" hint="Per kanji before the word counts as missed">
          <Stepper value={s.mistakesAllowed} min={0} max={6} onChange={(v) => updateSettings({ mistakesAllowed: v })} />
        </Row>
        <Row label="Stroke check" hint="Higher accepts messier strokes">
          <Stepper value={s.leniency} min={0.7} max={1.6} step={0.1} format={(v) => v.toFixed(1)} onChange={(v) => updateSettings({ leniency: v })} />
        </Row>
        <label className="setting-row">
          <span><div className="label">Strict stroke order</div><div className="hint">Strokes must be written in the right order</div></span>
          <input type="checkbox" checked={s.strictOrder} onChange={(e) => updateSettings({ strictOrder: e.target.checked })} style={{ width: 22, height: 22, accentColor: 'var(--accent)' }} />
        </label>
        <label className="setting-row">
          <span><div className="label">Free drawing</div><div className="hint">Draw without stroke checks, then grade yourself. Also switchable while writing</div></span>
          <input type="checkbox" checked={s.freeDraw} onChange={(e) => updateSettings({ freeDraw: e.target.checked })} style={{ width: 22, height: 22, accentColor: 'var(--accent)' }} />
        </label>
        <label className="setting-row">
          <span><div className="label">Read words aloud</div><div className="hint">Plays Anki's recording, or the device's Japanese voice if there is none</div></span>
          <input type="checkbox" checked={s.speak} onChange={(e) => updateSettings({ speak: e.target.checked })} style={{ width: 22, height: 22, accentColor: 'var(--accent)' }} />
        </label>
        <Row label="New day starts at" hint="Same as Anki's “next day starts at”">
          <Stepper value={s.rolloverHour} min={0} max={8} format={(v) => `${v}:00`} onChange={(v) => updateSettings({ rolloverHour: v })} />
        </Row>
      </div>

      <div className="card">
        <h2>Time</h2>
        <Row label="Earn rate" hint="Free minutes per minute of active writing (look-alikes earn half)">
          <Stepper value={s.earnRatio} min={0.5} max={10} step={0.5} format={(v) => `×${v}`} onChange={(v) => updateSettings({ earnRatio: v })} />
        </Row>
        <Row label="Maximum debt" hint="How far below zero you can borrow">
          <Stepper value={s.maxDebt} min={0} max={180} step={5} format={(v) => `${v} min`} onChange={(v) => updateSettings({ maxDebt: v })} />
        </Row>
      </div>

      <Reminders />

      <div className="card" id="lock-setup">
        <h2>Lock setup (iPhone)</h2>
        <p>
          Web apps can't block other apps by themselves, so KanjiLock uses one Shortcut and one automation.
          Unlocking here tells the shortcut until when apps stay open; opening a locked app sends you back to the Home Screen.
        </p>
        <h3>1. Add the shortcut</h3>
        <a className="btn dark" href="KanjiLock.shortcut" style={{ display: 'block', textAlign: 'center' }}>Add “KanjiLock” to Shortcuts</a>
        <p className="muted small">
          If it opens as a blank page instead, open this app's address in Safari and tap the button there. Keep the name “{s.shortcutName}”.
        </p>
        <h3>2. Create the automation</h3>
        <ol className="steps">
          <li>Shortcuts → Automation → <b>+</b> → <b>App</b>. Choose the distracting apps, select <b>Is Opened</b>, and <b>Run Immediately</b>.</li>
          <li>Next → <b>KanjiLock</b> (under My Shortcuts). Leave <b>Input</b> empty, and turn off <b>Notify When Run</b>.</li>
        </ol>
        <h3>3. Test it</h3>
        <ol className="steps">
          <li>Go to the Time tab and unlock 1 minute. Shortcuts opens briefly, then you can come back.</li>
          <li>Open a blocked app: it stays open. After the minute is up, it sends you to the Home Screen.</li>
        </ol>
        <p className="muted small">
          iOS doesn't let apps install automations, so step 2 has to be done by hand. The check runs when an app is opened, so an app that's already open stays open until you leave it.
        </p>
        <label className="field">
          <span>Unlock shortcut name</span>
          <input className="input" value={s.shortcutName} onChange={(e) => updateSettings({ shortcutName: e.target.value })} />
        </label>
      </div>

      <div className="card">
        <h2>Offline</h2>
        <Row label="Save ahead" hint="Stroke data for words due in the next days">
          <Stepper value={s.prefetchDays} min={1} max={14} format={(v) => `${v} days`} onChange={(v) => updateSettings({ prefetchDays: v })} />
        </Row>
        <p className="muted small" style={{ marginTop: 8 }}>{cached ?? '…'} kanji saved on this device.</p>
        <div className="row wrap">
          <button className="btn sm" disabled={!!dl} onClick={async () => { setDl('…'); const r = await prefetchUpcoming((d, t) => setDl(`${d} / ${t}`)); setDl(null); toast(r.missing ? `${r.missing} could not be downloaded` : 'Up to date'); }}>
            Save upcoming now
          </button>
          <button className="btn sm" disabled={!!dl} onClick={downloadJoyo}>{dl ?? 'Save all Jōyō kanji (~6 MB)'}</button>
        </div>
      </div>

      <div className="card">
        <h2>Backup</h2>
        <p>Your progress, time balance and notes live only on this device.</p>
        <input ref={backupRef} type="file" accept="application/json,.json" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f && confirm('Replace all data on this device with this backup?')) {
            try { await importBackup(f); } catch (err) { toast(String(err)); }
          }
        }} />
        <div className="row">
          <button className="btn sm" onClick={backup}>Export backup</button>
          <button className="btn sm" onClick={() => backupRef.current?.click()}>Restore</button>
        </div>
      </div>

      <p className="muted small" style={{ padding: '0 4px' }}>
        Stroke data: <a href="https://kanjivg.tagaini.net" style={{ color: 'inherit' }}>KanjiVG</a> (CC BY-SA 3.0).
        Kanji dictionary: KANJIDIC2 by EDRDG (CC BY-SA 4.0).
        Similar kanji: <a href="https://github.com/bee-san/kanji_anki" style={{ color: 'inherit' }}>Kani (bee-san)</a> &amp; Kiku.
      </p>
    </div>
  );
}

const EVERY = [30, 60, 90, 120, 180, 240, 360, 480];
const fmtEvery = (m: number) => (m < 60 ? `${m} min` : `${m / 60} h`);

function Reminders() {
  const { settings: s, notes } = useStore();
  const [busy, setBusy] = useState(false);
  const supported = pushSupported();

  const change = async (patch: Partial<SettingsT>) => {
    await updateSettings(patch);
    syncReminders(300);
  };

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const idx = Math.max(0, EVERY.indexOf(s.reminderEvery));

  return (
    <div className="card">
      <h2>Reminders</h2>
      <p>
        Every so often, get one of your kanji notes as a notification, so the stories stick. Tap it to open the kanji.
        {notes.size === 0 && ' Add notes in the Learned tab or after writing a kanji.'}
      </p>
      {!supported ? (
        <p className="muted small">
          Notifications need KanjiLock opened from the Home Screen (Share → Add to Home Screen), served by the KanjiLock server.
        </p>
      ) : (
        <>
          <label className="setting-row">
            <span>
              <div className="label">Send me my notes</div>
              <div className="hint">{notes.size} {notes.size === 1 ? 'note' : 'notes'} to pick from</div>
            </span>
            <input
              type="checkbox"
              checked={s.reminders}
              disabled={busy}
              onChange={(e) =>
                e.target.checked
                  ? run(enableReminders, 'Reminders on')
                  : run(disableReminders, 'Reminders off')
              }
              style={{ width: 22, height: 22, accentColor: 'var(--accent)' }}
            />
          </label>
          {s.reminders && (
            <>
              <Row label="About every" hint="The exact time varies a little">
                <Stepper value={idx} min={0} max={EVERY.length - 1} format={(i) => fmtEvery(EVERY[i])} onChange={(i) => change({ reminderEvery: EVERY[i] })} />
              </Row>
              <Row label="Quiet from" hint="No reminders at night">
                <Stepper value={s.quietFrom} min={0} max={23} format={(v) => `${v}:00`} onChange={(v) => change({ quietFrom: v })} />
              </Row>
              <Row label="Quiet until">
                <Stepper value={s.quietTo} min={0} max={23} format={(v) => `${v}:00`} onChange={(v) => change({ quietTo: v })} />
              </Row>
              <button className="btn sm" style={{ marginTop: 10 }} disabled={busy} onClick={() => run(sendTestReminder, 'Sent')}>
                Send one now
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <span>
        <div className="label">{label}</div>
        {hint && <div className="hint">{hint}</div>}
      </span>
      {children}
    </div>
  );
}
