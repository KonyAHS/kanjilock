// Memory-note reminders over Web Push (RFC 8030 / 8291 / 8292), with node:crypto only.
//
// The app sends its push subscription together with the user's kanji notes; every so often the
// server picks one note and pushes it. State lives in $DATA_DIR/push.json.

import { type webcrypto, createECDH, createPrivateKey, createPublicKey, generateKeyPairSync, hkdfSync, randomBytes, sign, createCipheriv } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface PushNote {
  /** The kanji (or word) the note belongs to. */
  key: string;
  text: string;
  /** Short reading/meaning shown next to the kanji. */
  hint?: string;
}

export interface PushSub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  notes: PushNote[];
  /** Average minutes between reminders. */
  everyMin: number;
  /** Local hours [quietFrom, quietTo) without reminders. Equal = never quiet. */
  quietFrom: number;
  quietTo: number;
  timeZone: string;
  nextAt: number;
  recent: string[];
}

interface Store {
  vapid: { publicKey: string; privateJwk: webcrypto.JsonWebKey };
  subs: PushSub[];
}

const b64u = (b: Buffer) => b.toString('base64url');
const unb64u = (s: string) => Buffer.from(s, 'base64url');

export class PushService {
  private store!: Store;
  private file: string;
  private saving = Promise.resolve();
  private dir: string;
  private subject: string;
  private log: (...a: unknown[]) => void;

  constructor(dir: string, subject: string, log: (...a: unknown[]) => void) {
    this.dir = dir;
    this.subject = subject;
    this.log = log;
    this.file = join(dir, 'push.json');
  }

  async init() {
    await mkdir(this.dir, { recursive: true });
    try {
      this.store = JSON.parse(await readFile(this.file, 'utf8'));
    } catch {
      const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const jwk = publicKey.export({ format: 'jwk' });
      const raw = Buffer.concat([Buffer.from([4]), unb64u(jwk.x!), unb64u(jwk.y!)]);
      this.store = { vapid: { publicKey: b64u(raw), privateJwk: privateKey.export({ format: 'jwk' }) }, subs: [] };
      await this.save();
      this.log('push: created VAPID keys in', this.file);
    }
    setInterval(() => this.tick().catch((e) => this.log('push tick failed', e)), 60_000).unref();
  }

  get publicKey() {
    return this.store.vapid.publicKey;
  }

  private save() {
    // Serialize writes; write-then-rename so a crash never leaves half a file.
    this.saving = this.saving.then(async () => {
      const tmp = this.file + '.tmp';
      await writeFile(tmp, JSON.stringify(this.store));
      await rename(tmp, this.file);
    });
    return this.saving;
  }

  /** Adds or updates a subscription (settings and notes). */
  async upsert(input: unknown) {
    const b = input as Partial<PushSub> & { subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } } };
    const sub = b.subscription;
    if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys.auth) throw new Error('Bad subscription');
    const notes = (Array.isArray(b.notes) ? b.notes : [])
      .filter((n): n is PushNote => typeof n?.key === 'string' && typeof n.text === 'string' && !!n.text.trim())
      .slice(0, 5000)
      .map((n) => ({ key: n.key.slice(0, 40), text: n.text.slice(0, 500), hint: typeof n.hint === 'string' ? n.hint.slice(0, 80) : undefined }));
    const everyMin = Math.min(24 * 60, Math.max(15, Number(b.everyMin) || 120));
    const hour = (v: unknown, d: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 24 ? (v as number) : d);
    let timeZone = typeof b.timeZone === 'string' ? b.timeZone : 'UTC';
    try {
      new Intl.DateTimeFormat('en', { timeZone });
    } catch {
      timeZone = 'UTC';
    }
    const prev = this.store.subs.find((s) => s.endpoint === sub.endpoint);
    const next: PushSub = {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      notes,
      everyMin,
      quietFrom: hour(b.quietFrom, 22),
      quietTo: hour(b.quietTo, 8),
      timeZone,
      // Keep the pending time unless the interval changed.
      nextAt: prev && prev.everyMin === everyMin ? prev.nextAt : Date.now() + jitter(everyMin),
      recent: prev?.recent ?? [],
    };
    this.store.subs = [...this.store.subs.filter((s) => s.endpoint !== sub.endpoint), next];
    await this.save();
    return { notes: notes.length, nextAt: next.nextAt };
  }

  async remove(endpoint: unknown) {
    this.store.subs = this.store.subs.filter((s) => s.endpoint !== endpoint);
    await this.save();
  }

  /** Sends one reminder now (for the "Send a test" button). */
  async test(endpoint: unknown) {
    const sub = this.store.subs.find((s) => s.endpoint === endpoint);
    if (!sub) throw new Error('Not subscribed');
    const ok = await this.remind(sub, true);
    await this.save();
    if (!ok) throw new Error('The push service refused the message');
  }

  private async tick() {
    const now = Date.now();
    let changed = false;
    for (const sub of [...this.store.subs]) {
      if (sub.nextAt > now) continue;
      changed = true;
      if (!sub.notes.length || isQuiet(sub, now)) {
        // Try again a bit later; quiet hours just push the reminder past them.
        sub.nextAt = now + 15 * 60_000;
        continue;
      }
      await this.remind(sub, false);
      sub.nextAt = now + jitter(sub.everyMin);
    }
    if (changed) await this.save();
  }

  /** Picks a note (avoiding recent ones) and pushes it. Returns false if the push failed. */
  private async remind(sub: PushSub, test: boolean) {
    const fresh = sub.notes.filter((n) => !sub.recent.includes(n.key));
    const pool = fresh.length ? fresh : sub.notes;
    const note = pool[Math.floor(Math.random() * pool.length)];
    const payload = note
      ? { title: note.hint ? `${note.key}　${note.hint}` : note.key, body: note.text, key: note.key }
      : { title: 'KanjiLock', body: test ? 'Reminders work. Add notes to your kanji to get them here.' : '', key: '' };
    if (note) sub.recent = [note.key, ...sub.recent.filter((k) => k !== note.key)].slice(0, Math.min(20, Math.floor(sub.notes.length / 2)));
    try {
      const res = await sendPush(sub, JSON.stringify(payload), this.store.vapid, this.subject);
      if (res.status === 404 || res.status === 410) {
        this.log('push: subscription gone, removing');
        this.store.subs = this.store.subs.filter((s) => s.endpoint !== sub.endpoint);
        return false;
      }
      if (!res.ok) {
        this.log('push: send failed', res.status, await res.text().catch(() => ''));
        return false;
      }
      return true;
    } catch (e) {
      this.log('push: send error', e);
      return false;
    }
  }
}

/** Interval with ±25% randomness, so reminders feel "from time to time". */
const jitter = (everyMin: number) => everyMin * 60_000 * (0.75 + Math.random() * 0.5);

function isQuiet(sub: PushSub, now: number) {
  if (sub.quietFrom === sub.quietTo) return false;
  const h = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: sub.timeZone }).format(now));
  return sub.quietFrom < sub.quietTo ? h >= sub.quietFrom && h < sub.quietTo : h >= sub.quietFrom || h < sub.quietTo;
}

// ---------------- Web Push wire format ----------------

export function vapidHeader(endpoint: string, vapid: Store['vapid'], subject: string) {
  const enc = (o: object) => b64u(Buffer.from(JSON.stringify(o)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject };
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc(claims)}`;
  const key = createPrivateKey({ key: vapid.privateJwk, format: 'jwk' });
  const sig = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${b64u(sig)}, k=${vapid.publicKey}`;
}

/** aes128gcm content encoding (RFC 8291), single record. */
export function encryptPayload(payload: Buffer, p256dh: string, auth: string, salt = randomBytes(16)) {
  const uaPublic = unb64u(p256dh);
  const authSecret = unb64u(auth);
  createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(uaPublic.subarray(1, 33)), y: b64u(uaPublic.subarray(33, 65)) }, format: 'jwk' }); // validates the point
  const ecdh = createECDH('prime256v1');
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

function sendPush(sub: PushSub, payload: string, vapid: Store['vapid'], subject: string) {
  return fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      authorization: vapidHeader(sub.endpoint, vapid, subject),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(6 * 3600),
      urgency: 'normal',
    },
    body: encryptPayload(Buffer.from(payload), sub.keys.p256dh, sub.keys.auth),
    signal: AbortSignal.timeout(15_000),
  });
}
