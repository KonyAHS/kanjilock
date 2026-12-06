// KanjiLock server: serves the built PWA and exposes the user's Anki collection (read-only).
//
// It asks the running Anki (via AnkiConnect) to sync with AnkiWeb, then reads a snapshot copy of
// the collection file. It never writes to the collection.
//
// Env:
//   PORT              default 3005
//   HOST              default 0.0.0.0
//   DIST              built PWA directory (default ./dist)
//   ANKI_PROFILE_DIR  directory containing collection.anki2 (required for /api/anki)
//   ANKICONNECT_URL   e.g. http://host.docker.internal:8765 (optional; enables sync)
//   SYNC_MIN_GAP_S    minimum seconds between AnkiWeb syncs (default 60)
//   DATA_DIR          writable directory for push reminders (default ./data)
//   PUSH_SUBJECT      contact URL push services require (never emailed) (default https://github.com/KonyAHS/kanjilock)

import { execFile } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { copyFile, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, normalize, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import { readCollection } from '../src/lib/ankiRead.ts';
import { PushService } from './push.ts';

const PORT = Number(process.env.PORT ?? 3005);
const HOST = process.env.HOST ?? '0.0.0.0';
const DIST = resolve(process.env.DIST ?? 'dist');
const PROFILE = process.env.ANKI_PROFILE_DIR ?? '';
const ANKICONNECT = process.env.ANKICONNECT_URL ?? '';
const SYNC_MIN_GAP = Number(process.env.SYNC_MIN_GAP_S ?? 60) * 1000;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

const push = new PushService(resolve(process.env.DATA_DIR ?? 'data'), process.env.PUSH_SUBJECT ?? 'https://github.com/KonyAHS/kanjilock', log);
const pushReady = push.init().then(
  () => true,
  (e) => (log('push disabled:', e instanceof Error ? e.message : e), false),
);

// ---------------- Anki ----------------

let lastSync: number | null = null;
let lastSyncError: string | null = null;
let syncing: Promise<void> | null = null;

async function ankiConnect(action: string, params: object = {}, timeoutMs = 90_000) {
  const res = await fetch(ANKICONNECT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, version: 6, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.json()) as { result: unknown; error: string | null };
  if (body.error) throw new Error(body.error);
  return body.result;
}

/** Asks Anki to sync with AnkiWeb. Errors are recorded, not thrown: stale data beats no data. */
function syncAnkiWeb(): Promise<void> {
  if (!ANKICONNECT) return Promise.resolve();
  if (syncing) return syncing;
  if (lastSync && Date.now() - lastSync < SYNC_MIN_GAP) return Promise.resolve();
  syncing = (async () => {
    try {
      await ankiConnect('sync');
      lastSync = Date.now();
      lastSyncError = null;
      log('synced with AnkiWeb');
    } catch (e) {
      lastSyncError = `AnkiWeb sync failed: ${e instanceof Error ? e.message : e}`;
      log(lastSyncError);
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

const collectionPath = () => join(PROFILE, 'collection.anki2');

/**
 * Anki keeps the collection open with an exclusive lock, so read a copy (db + WAL).
 * Retries in case the copy catches a write in progress.
 */
async function readSnapshot(rollover: number) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const dir = await mkdtemp(join(tmpdir(), 'kanjilock-'));
    try {
      const src = collectionPath();
      const dst = join(dir, 'collection.anki2');
      await copyFile(src, dst);
      await copyFile(src + '-wal', dst + '-wal').catch(() => {});
      // Anki declares some columns COLLATE unicase (its own collation), which plain SQLite
      // doesn't have, so queries on e.g. `fields` fail. Strip it from the schema of this
      // throwaway copy only; the real collection is never opened.
      {
        const w = new DatabaseSync(dst);
        try {
          w.enableDefensive?.(false); // Node 24+; older versions aren't defensive by default
          w.exec('PRAGMA writable_schema=ON');
          w.exec("UPDATE sqlite_master SET sql = replace(sql, ' COLLATE unicase', '') WHERE sql LIKE '%COLLATE unicase%'");
          w.exec('PRAGMA writable_schema=OFF');
        } finally {
          w.close();
        }
      }
      const db = new DatabaseSync(dst, { readOnly: true });
      try {
        // Adapter: readCollection expects sql.js's exec() result shape.
        const adapter = {
          exec(sql: string) {
            const rows = db.prepare(sql).all() as Record<string, unknown>[];
            return rows.length ? [{ columns: Object.keys(rows[0]), values: rows.map((r) => Object.values(r)) }] : [];
          },
        };
        return readCollection(adapter as never, rollover);
      } finally {
        db.close();
      }
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  throw lastErr;
}

async function collectionReadable() {
  if (!PROFILE) return false;
  try {
    await stat(collectionPath());
    return true;
  } catch {
    return false;
  }
}

// ---------------- Media ----------------

const PLAYABLE: Record<string, string> = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav' };
const converted = new Map<string, Buffer>(); // small LRU of transcoded clips
const converting = new Map<string, Promise<Buffer>>();
const CONVERTED_MAX = 300;

function parseRange(header: string | undefined, size: number): [number, number] | 'invalid' | null {
  if (!header) return null;
  const m = header.match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (!m[1] && !m[2])) return 'invalid';
  let start: number, end: number;
  if (!m[1]) {
    const suffix = Number(m[2]);
    if (suffix <= 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  if (start > end || start >= size) return 'invalid';
  return [start, end];
}

function sendMedia(req: IncomingMessage, res: ServerResponse, type: string, size: number, body: Buffer | string) {
  const cache = 'public, max-age=31536000, immutable';
  const range = parseRange(req.headers.range, size);
  if (range === 'invalid') {
    res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
    return;
  }
  if (range) {
    const [start, end] = range;
    res.writeHead(206, {
      'content-type': type,
      'content-length': end - start + 1,
      'content-range': `bytes ${start}-${end}/${size}`,
      'accept-ranges': 'bytes',
      'cache-control': cache,
    });
    if (req.method === 'HEAD') return void res.end();
    if (typeof body === 'string') return void createReadStream(body, { start, end }).pipe(res);
    return void res.end(body.subarray(start, end + 1));
  }
  res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes', 'cache-control': cache });
  if (req.method === 'HEAD') return void res.end();
  if (typeof body === 'string') return void createReadStream(body).pipe(res);
  res.end(body);
}

/** Audio from collection.media. Formats iOS can't play reliably (ogg, opus, webm…) are converted to MP3. */
async function serveMedia(req: IncomingMessage, res: ServerResponse, raw: string) {
  const name = decodeURIComponent(raw);
  if (!PROFILE || !name || name !== basename(name) || name.startsWith('.')) return res.writeHead(400).end();
  const file = join(PROFILE, 'collection.media', name);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return res.writeHead(404).end();
  const type = PLAYABLE[extname(name).toLowerCase()];
  if (type) return sendMedia(req, res, type, info.size, file);
  let mp3 = converted.get(name);
  if (!mp3) {
    let job = converting.get(name);
    if (!job) {
      job = new Promise<Buffer>((ok, fail) =>
        execFile(
          'ffmpeg',
          ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-b:a', '64k', '-f', 'mp3', 'pipe:1'],
          { encoding: 'buffer', maxBuffer: 20 * 1024 * 1024, timeout: 20_000 },
          (err, out) => (err ? fail(err) : ok(out)),
        ),
      ).finally(() => converting.delete(name));
      converting.set(name, job);
    }
    mp3 = await job;
    converted.set(name, mp3);
    if (converted.size > CONVERTED_MAX) converted.delete(converted.keys().next().value!);
  }
  sendMedia(req, res, 'audio/mpeg', mp3.length, mp3);
}

// ---------------- HTTP ----------------

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(req: IncomingMessage, res: ServerResponse, status: number, data: unknown) {
  let body: Buffer = Buffer.from(JSON.stringify(data));
  const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (body.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    body = gzipSync(body);
    headers['content-encoding'] = 'gzip';
  }
  res.writeHead(status, headers).end(body);
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
  let rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  let file = resolve(DIST, rel);
  if (file !== DIST && !file.startsWith(DIST + sep)) return res.writeHead(403).end();
  let info = await stat(file).catch(() => null);
  if (!info || info.isDirectory()) {
    // SPA: everything that isn't a file is the app.
    rel = 'index.html';
    file = join(DIST, rel);
    info = await stat(file).catch(() => null);
    if (!info) return res.writeHead(404).end('Not built. Run npm run build.');
  }
  const ext = extname(file);
  const immutable = rel.startsWith('assets' + sep) || rel.startsWith('assets/');
  res.writeHead(200, {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

async function readJson(req: IncomingMessage, limit = 2 * 1024 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new Error('Body too large');
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function handlePush(req: IncomingMessage, res: ServerResponse, action: string) {
  if (!(await pushReady)) return sendJson(req, res, 503, { error: 'Reminders are not available on this server.' });
  if (action === 'key') return sendJson(req, res, 200, { publicKey: push.publicKey });
  if (req.method !== 'POST') return res.writeHead(405).end();
  const body = (await readJson(req)) as { endpoint?: string };
  try {
    if (action === 'subscribe') return sendJson(req, res, 200, await push.upsert(body));
    if (action === 'unsubscribe') return (await push.remove(body.endpoint), sendJson(req, res, 200, { ok: true }));
    if (action === 'test') return (await push.test(body.endpoint), sendJson(req, res, 200, { ok: true }));
  } catch (e) {
    return sendJson(req, res, 400, { error: e instanceof Error ? e.message : String(e) });
  }
  res.writeHead(404).end();
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  // Works whether the app is mounted at / or under a path prefix.
  const api = url.pathname.match(/\/api\/(status|anki)$/)?.[1];
  const media = url.pathname.match(/\/api\/media\/([^/]+)$/)?.[1];
  const pushAction = url.pathname.match(/\/api\/push\/(key|subscribe|unsubscribe|test)$/)?.[1];
  try {
    if (media) return await serveMedia(req, res, media);
    if (pushAction) return await handlePush(req, res, pushAction);
    if (api === 'status') {
      return sendJson(req, res, 200, {
        ok: true,
        loggedIn: await collectionReadable(),
        lastSync,
        error: lastSyncError,
      });
    }
    if (api === 'anki') {
      if (!(await collectionReadable())) return sendJson(req, res, 503, { error: 'Anki collection not found on the server.' });
      const rollover = Math.min(23, Math.max(0, Number(url.searchParams.get('rollover') ?? 4) || 0));
      if (url.searchParams.get('sync') === '1') await syncAnkiWeb();
      const data = await readSnapshot(rollover);
      return sendJson(req, res, 200, { ...data, syncedAt: lastSync });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    await serveStatic(req, res, url.pathname);
  } catch (e) {
    log('error', req.url, e);
    if (!res.headersSent) sendJson(req, res, 500, { error: e instanceof Error ? e.message : String(e) });
  }
});

server.listen(PORT, HOST, () => {
  log(`KanjiLock on http://${HOST}:${PORT} · dist=${DIST} · profile=${PROFILE || '(none)'} · ankiconnect=${ANKICONNECT || '(off)'}`);
});

// Quick check that the dist exists at startup, for clearer logs.
readFile(join(DIST, 'index.html')).catch(() => log('warning: no build found in', DIST));
