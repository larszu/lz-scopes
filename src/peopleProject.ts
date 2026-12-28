// An explicit local snapshot. No detector/appearance information, project title,
// key or passphrase is persisted. Reopening always starts with unbound IDs.
import { MAX_PEOPLE, type Preference } from './productionPeople';
const PREFIX = 'lzs.people.v1.';
const TTL = 24 * 60 * 60 * 1000;
const utf8 = new TextEncoder();
const encode = (a: Uint8Array) => btoa(String.fromCharCode(...a));
const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const address = (id: string) => {
  if (!/^[0-9a-f]{24}$/.test(id)) throw Error('project');
  return PREFIX + id;
};
const aad = (id: string, expires: number) => utf8.encode(address(id) + '/' + expires);
async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  if (passphrase.length < 12) throw Error('passphrase');
  const key = await crypto.subtle.importKey('raw', utf8.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, key,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function projects(storage: Storage, now = Date.now()) {
  const ids: string[] = [];
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    const id = key.slice(PREFIX.length);
    if (!/^[0-9a-f]{24}$/.test(id)) continue;
    try {
      const expires = JSON.parse(storage.getItem(key)!).expires;
      if (!Number.isSafeInteger(expires) || expires <= now) storage.removeItem(key);
      else ids.push(id);
    } catch { storage.removeItem(key); }
  }
  return ids;
}
export function eraseProject(storage: Storage, id: string) { storage.removeItem(address(id)); }

// Keep an encrypted revision, never the password. A second window replacing
// this project (e.g. deleting a subject) invalidates all stale open copies.
export function projectRevision(storage: Storage, id: string) {
  const revision = storage.getItem(address(id));
  if (!revision) throw Error('project');
  return { id, current: () => storage.getItem(address(id)) === revision };
}

function validate(list: Preference[]) {
  if (!Array.isArray(list) || list.length > MAX_PEOPLE || list.some(p => !Number.isSafeInteger(p?.id) || p.id < 1 || typeof p.trackingWanted !== 'boolean')
      || new Set(list.map(p => p.id)).size !== list.length) throw Error('project');
  return list.map(({ id, trackingWanted }) => ({ id, trackingWanted }));
}

/** Replacing an existing snapshot requires the passphrase again, preserves
 * its original expiry, and cannot resurrect a concurrently deleted project. */
export async function saveProject(storage: Storage, prefs: Preference[], passphrase: string, now?: number, existing?: string, current = () => true) {
  const clean = validate(prefs);
  if (!current()) throw Error('cancelled');
  const id = existing ?? Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  const old = storage.getItem(address(id));
  if (existing !== undefined) await loadProject(storage, id, passphrase, now);
  else if (old !== null) throw Error('project');
  const expires = old ? JSON.parse(old).expires : (now ?? Date.now()) + TTL;
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(passphrase, salt);
  const bytes = utf8.encode(JSON.stringify(clean));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(id, expires) }, key, bytes);
  if (!current() || storage.getItem(address(id)) !== old) throw Error('cancelled');
  if (expires <= (now ?? Date.now())) { eraseProject(storage, id); throw Error('expired'); }
  storage.setItem(address(id), JSON.stringify({ expires, salt: encode(salt), iv: encode(iv), data: encode(new Uint8Array(cipher)) }));
  return id;
}
export async function loadProject(storage: Storage, id: string, passphrase: string, now?: number): Promise<Preference[]> {
  const raw = storage.getItem(address(id));
  if (!raw || raw.length > 16384) throw Error('project');
  const { expires, salt, iv, data } = JSON.parse(raw);
  if (!Number.isSafeInteger(expires) || expires <= (now ?? Date.now())) { eraseProject(storage, id); throw Error('expired'); }
  const key = await derive(passphrase, decode(salt));
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv), additionalData: aad(id, expires) }, key, decode(data));
  if (storage.getItem(address(id)) !== raw) throw Error('project');
  if (expires <= (now ?? Date.now())) { eraseProject(storage, id); throw Error('expired'); }
  return validate(JSON.parse(new TextDecoder().decode(bytes)));
}
