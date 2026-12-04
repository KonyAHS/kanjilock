import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '../components/ui';
import { cleanField, cleanMeaning, guessMapping, type ParsedCollection } from '../lib/ankiCore';
import { applyCollection, fetchServerCollection, serverStatus, type ServerStatus } from '../lib/ankiServer';
import { useStore } from '../lib/store';
import type { FieldMapping } from '../lib/types';

const ago = (ts: number) => {
  const m = Math.round((Date.now() - ts) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

export function AnkiImport() {
  const { settings, lastImport } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedCollection | null>(null);
  const [decks, setDecks] = useState<Set<string>>(new Set());
  const [maps, setMaps] = useState<Record<string, FieldMapping>>({});
  const [error, setError] = useState<string | null>(null);
  const [server, setServer] = useState<ServerStatus | null | undefined>(undefined);
  const [showFile, setShowFile] = useState(false);

  useEffect(() => {
    serverStatus().then(setServer);
  }, []);

  const review = (p: ParsedCollection) => {
    const remembered = settings.ankiDecks;
    setDecks(new Set(p.decks.map((d) => d.name).filter((d) => !remembered || remembered.includes(d))));
    setMaps(Object.fromEntries(p.notetypes.map((nt) => {
      const saved = settings.ankiMappings[nt.name];
      return [nt.name, saved && nt.fields.includes(saved.word) ? saved : guessMapping(nt.fields)];
    })));
    setParsed(p);
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const onFile = (f: File | undefined) =>
    f &&
    run('Reading file…', async () => {
      const { parseAnkiFile } = await import('../lib/anki');
      review(await parseAnkiFile(f, settings.rolloverHour));
      if (fileRef.current) fileRef.current.value = '';
    });

  const syncServer = () =>
    run('Syncing with AnkiWeb…', async () => {
      const p = await fetchServerCollection(true);
      setServer(await serverStatus());
      review(p);
    });

  const selectedCount = useMemo(() => parsed?.notes.filter((n) => decks.has(n.deck)).length ?? 0, [parsed, decks]);

  const doImport = () =>
    parsed &&
    run('Importing…', async () => {
      const res = await applyCollection(parsed, maps, decks, setBusy);
      setParsed(null);
      toast(`${res.added} new, ${res.updated} updated${res.skipped ? `, ${res.skipped} skipped` : ''}`);
    });

  return (
    <div>
      <input ref={fileRef} type="file" accept=".apkg,.colpkg,application/zip,application/octet-stream" hidden onChange={(e) => onFile(e.target.files?.[0])} />

      {!parsed && (
        <>
          {server === undefined ? (
            <p className="muted small">Checking for the sync server…</p>
          ) : server ? (
            <>
              <p>
                {server.loggedIn
                  ? `Connected to your Anki${server.lastSync ? ` · last AnkiWeb sync ${ago(server.lastSync)}` : ''}.`
                  : "The server can't find your Anki collection. Check ANKI_PROFILE_DIR (see README)."}
                {settings.ankiDecks && server.loggedIn ? ' Syncs automatically when you open the app.' : ''}
              </p>
              {server.error && <p style={{ color: 'var(--accent)' }}>{server.error}</p>}
              <button className="btn primary" disabled={!!busy || !server.loggedIn} onClick={syncServer}>
                {busy ?? (settings.ankiDecks ? 'Sync now' : 'Sync and choose decks')}
              </button>
              {lastImport && <span className="muted small" style={{ marginLeft: 10 }}>Updated {ago(lastImport)}</span>}
              <div style={{ marginTop: 10 }}>
                <button className="btn ghost sm" style={{ padding: 0 }} onClick={() => setShowFile(!showFile)}>
                  {showFile ? 'Hide file import' : 'Import a file instead'}
                </button>
              </div>
            </>
          ) : (
            <p className="muted small">No sync server found, so import an exported deck file.</p>
          )}

          {(server === null || showFile) && (
            <div style={{ marginTop: 10 }}>
              <ol className="steps">
                <li>In Anki, export your deck as <b>Anki Deck Package (.apkg)</b> with <b>Include scheduling information</b> turned on.</li>
                <li>Pick the file here.</li>
              </ol>
              <button className="btn" disabled={!!busy} onClick={() => fileRef.current?.click()}>
                {busy ?? 'Choose .apkg file'}
              </button>
            </div>
          )}
        </>
      )}
      {error && <p style={{ color: 'var(--accent)', marginTop: 10 }}>{error}</p>}

      {parsed && (
        <div className="stack">
          <h3 style={{ marginBottom: 0 }}>Decks</h3>
          {parsed.decks.map((d) => (
            <label key={d.name} className="toggle">
              <span>{d.name} <span className="muted small">· {d.count} notes</span></span>
              <input
                type="checkbox"
                checked={decks.has(d.name)}
                onChange={(e) => {
                  const n = new Set(decks);
                  if (e.target.checked) n.add(d.name); else n.delete(d.name);
                  setDecks(n);
                }}
              />
            </label>
          ))}
          {parsed.notetypes
            .filter((nt) => parsed.notes.some((n) => n.notetype === nt.name && decks.has(n.deck)))
            .map((nt) => {
              const m = maps[nt.name];
              const sample = parsed.notes.find((n) => n.notetype === nt.name && decks.has(n.deck));
              const set = (k: keyof FieldMapping, v: string) => setMaps({ ...maps, [nt.name]: { ...m, [k]: v } });
              return (
                <div key={nt.name} className="card" style={{ boxShadow: 'none', background: 'var(--bg)' }}>
                  <h3>{nt.name} <span className="muted small">· {nt.count} notes</span></h3>
                  {(['word', 'reading', 'meaning', 'sentence'] as const).map((k) => (
                    <label key={k} className="field" style={{ marginBottom: 8 }}>
                      <span style={{ textTransform: 'capitalize' }}>{k === 'word' ? 'Word (to write)' : k}</span>
                      <select className="input" value={m[k]} onChange={(e) => set(k, e.target.value)}>
                        <option value="">{k === 'word' ? 'Skip this note type' : '—'}</option>
                        {nt.fields.map((f) => <option key={f} value={f}>{f}</option>)}
                      </select>
                      {sample && m[k] && <small className="jp">{(k === 'meaning' ? cleanMeaning : cleanField)(sample.fields[m[k]] ?? '').slice(0, 60) || '(empty)'}</small>}
                    </label>
                  ))}
                </div>
              );
            })}
          <div className="row">
            <button className="btn" onClick={() => setParsed(null)}>Cancel</button>
            <button className="btn primary" style={{ flex: 1 }} disabled={!!busy || selectedCount === 0} onClick={doImport}>
              {busy ?? `Import ${selectedCount} notes`}
            </button>
          </div>
        </div>
      )}
      {!parsed && busy && <p className="muted small" style={{ marginTop: 8 }}>{busy}</p>}
    </div>
  );
}
