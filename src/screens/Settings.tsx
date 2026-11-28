import { useEffect, useRef, useState } from 'react';
import { Stepper, toast } from '../components/ui';
import { loadKanjiData } from '../lib/kanjidata';
import { cachedChars, prefetchChars } from '../lib/kanjivg';
import { exportBackup, importBackup, prefetchUpcoming, updateSettings, useStore } from '../lib/store';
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
          <span><div className="label">Read words aloud</div><div className="hint">Uses the device's Japanese voice</div></span>
          <input type="checkbox" checked={s.speak} onChange={(e) => updateSettings({ speak: e.target.checked })} style={{ width: 22, height: 22, accentColor: 'var(--accent)' }} />
        </label>
        <Row label="New day starts at" hint="Same as Anki's “next day starts at”">
          <Stepper value={s.rolloverHour} min={0} max={8} format={(v) => `${v}:00`} onChange={(v) => updateSettings({ rolloverHour: v })} />
        </Row>
      </div>

      <div className="card">
        <h2>Time</h2>
        <Row label="Earn rate" hint="Free minutes per minute of active writing">
          <Stepper value={s.earnRatio} min={0.5} max={10} step={0.5} format={(v) => `×${v}`} onChange={(v) => updateSettings({ earnRatio: v })} />
        </Row>
        <Row label="Maximum debt" hint="How far below zero you can borrow">
          <Stepper value={s.maxDebt} min={0} max={180} step={5} format={(v) => `${v} min`} onChange={(v) => updateSettings({ maxDebt: v })} />
        </Row>
      </div>

      <div className="card" id="lock-setup">
        <h2>Lock setup (iPhone)</h2>
        <p>
          Web apps can't block other apps by themselves, so KanjiLock uses two Shortcuts and an automation.
          Unlocking here sends the number of minutes to Shortcuts; opening a locked app sends you back to the Home Screen.
        </p>
        <h3>1. Shortcut “{s.shortcutName}”</h3>
        <ol className="steps">
          <li>Shortcuts → <b>+</b> → name it exactly <span className="code">{s.shortcutName}</span>.</li>
          <li>Add <b>Save File</b>. Set the file to <b>Shortcut Input</b>, turn off <b>Ask Where to Save</b>, set the path to <span className="code">kanjilock.txt</span> and turn on <b>Overwrite If File Exists</b>.</li>
          <li>If Shortcuts shows “Receive input from…”, choose <b>Text</b> and “If there's no input: <b>Continue</b>”.</li>
        </ol>
        <h3>2. Shortcut “KanjiLock Gate”</h3>
        <ol className="steps">
          <li><b>Get File</b> from the Shortcuts folder, path <span className="code">kanjilock.txt</span>, <b>Error If Not Found</b> off.</li>
          <li><b>Get Details of Files</b> → <b>Last Modified Date</b> of that file.</li>
          <li><b>Get Numbers from Input</b> with the file.</li>
          <li><b>Adjust Date</b>: Add <b>Numbers</b> minutes to <b>Last Modified Date</b>.</li>
          <li><b>If</b> <b>Adjusted Date</b> <i>is before</i> <b>Current Date</b>:</li>
          <li style={{ listStyle: 'none' }}>→ <b>Show Notification</b> “Locked — earn time in KanjiLock”, then <b>Go to Home Screen</b>. End If.</li>
        </ol>
        <h3>3. Automation</h3>
        <ol className="steps">
          <li>Shortcuts → Automation → <b>+</b> → <b>App</b>. Choose the distracting apps, select <b>Is Opened</b>, and <b>Run Immediately</b>.</li>
          <li>Action: <b>Run Shortcut</b> → KanjiLock Gate. Turn off <b>Notify When Run</b>.</li>
        </ol>
        <p className="muted small">
          Unlock once from the Time tab to create the file. The gate checks when an app is opened, so an app that is already open stays open until you leave it.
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
      </p>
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
