import Dexie from 'dexie';

const FORBIDDEN_KEYS = new Set(['password', 'token', 'jwt', 'secret']);

/**
 * Local IndexedDB database for offline-first storage and background synchronization.
 * Every cached entity and queued mutation is scoped by ownerId (authenticated user _id).
 */
export const db = new Dexie('VidyaQuestOfflineDB');

db.version(1).stores({
  entities: 'key, ownerId, entityType, updatedAt',
  attempts: 'localId, ownerId, quizId, syncStatus, createdAt',
  syncQueue: '++seq, id, ownerId, entityType, tempId, status, nextRetryAt, createdAt',
  idMap: 'key, ownerId, tempId, serverId, createdAt',
  syncMeta: 'key, ownerId',
});

/**
 * Prevents storing plaintext credentials or secrets in IndexedDB.
 */
export function assertNoSecrets(value, path = 'payload') {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoSecrets(item, `${path}[${idx}]`));
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) {
      throw new Error(`Security policy: "${path}.${k}" cannot be persisted in offline storage.`);
    }
    if (v && typeof v === 'object') {
      assertNoSecrets(v, `${path}.${k}`);
    }
  }
}

/**
 * Resolves the active authenticated user ID for scoping IndexedDB reads/writes.
 */
export function getActiveOwnerId() {
  try {
    const raw = localStorage.getItem('vq_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?._id ? String(parsed._id) : null;
  } catch {
    return null;
  }
}

export function makeEntityKey(ownerId, cacheKey) {
  return `${ownerId}:${cacheKey}`;
}

export default db;
