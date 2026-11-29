import db, { getActiveOwnerId, makeEntityKey } from './db';
import { setCached } from '../utils/cache';

/**
 * Strips functions/non-cloneable values so objects persist cleanly in IndexedDB.
 */
function toCloneable(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

export async function getOfflineEntity(cacheKey, ownerId = getActiveOwnerId()) {
  if (!ownerId || !cacheKey) return null;
  try {
    const row = await db.entities.get(makeEntityKey(ownerId, cacheKey));
    return row || null;
  } catch (err) {
    console.warn('IndexedDB read failed:', err);
    return null;
  }
}

export async function setOfflineEntity(
  cacheKey,
  data,
  { ownerId = getActiveOwnerId(), entityType = 'collection', synced = true } = {}
) {
  if (!ownerId || !cacheKey || data === undefined) return;
  try {
    const now = Date.now();
    await db.entities.put({
      key: makeEntityKey(ownerId, cacheKey),
      ownerId,
      entityType,
      data: toCloneable(data),
      updatedAt: now,
      syncedAt: synced ? now : null,
    });
  } catch (err) {
    console.warn('IndexedDB write failed:', err);
  }
}

export async function updateOfflineEntity(
  cacheKey,
  updaterFn,
  { ownerId = getActiveOwnerId(), entityType = 'collection', defaultValue = null } = {}
) {
  if (!ownerId || !cacheKey) return defaultValue;
  const existing = await getOfflineEntity(cacheKey, ownerId);
  const currentData = existing ? existing.data : defaultValue;
  const nextData = updaterFn(currentData);
  await setOfflineEntity(cacheKey, nextData, { ownerId, entityType, synced: false });
  setCached(cacheKey, nextData);
  return nextData;
}

export async function saveOfflineQuizAttempt(record, ownerId = getActiveOwnerId()) {
  if (!ownerId) return null;
  const entry = {
    localId: record.localId,
    ownerId,
    quizId: String(record.quizId),
    quizTitle: record.quizTitle || 'Quiz',
    answers: record.answers,
    timeTaken: record.timeTaken || 0,
    syncStatus: record.syncStatus || 'pending',
    serverResult: record.serverResult || null,
    createdAt: record.createdAt || Date.now(),
  };
  await db.attempts.put(entry);
  return entry;
}

export async function updateOfflineQuizAttempt(localId, patch) {
  if (!localId) return;
  await db.attempts.update(localId, patch);
}

export async function getOfflineQuizAttempts(ownerId = getActiveOwnerId()) {
  if (!ownerId) return [];
  return db.attempts.where('ownerId').equals(ownerId).reverse().sortBy('createdAt');
}

export async function getSyncMeta(key, ownerId = getActiveOwnerId()) {
  if (!ownerId) return null;
  const row = await db.syncMeta.get(`${ownerId}:${key}`);
  return row ? row.value : null;
}

export async function setSyncMeta(key, value, ownerId = getActiveOwnerId()) {
  if (!ownerId) return;
  await db.syncMeta.put({
    key: `${ownerId}:${key}`,
    ownerId,
    value: toCloneable(value),
  });
}

/**
 * Gently prefetches quiz payloads for a selected subject so they can be played offline.
 * Caps prefetched quizzes to avoid excessive mobile data usage.
 */
export async function prefetchSubjectQuizzes(quizzes, fetchQuizById, ownerId = getActiveOwnerId()) {
  if (!ownerId || !Array.isArray(quizzes) || quizzes.length === 0) return [];
  const cachedIds = [];

  for (const q of quizzes.slice(0, 6)) {
    const cacheKey = `quiz:${q._id}`;
    const existing = await getOfflineEntity(cacheKey, ownerId);
    if (existing?.data) {
      cachedIds.push(q._id);
      continue;
    }
    try {
      const data = await fetchQuizById(q._id);
      if (data) {
        await setOfflineEntity(cacheKey, data, {
          ownerId,
          entityType: 'quizDetail',
          synced: true,
        });
        cachedIds.push(q._id);
      }
    } catch {
      break; // Stop prefetching immediately if connectivity drops
    }
  }

  return cachedIds;
}

export async function getOfflineQuizIds(quizIds, ownerId = getActiveOwnerId()) {
  if (!ownerId || !Array.isArray(quizIds) || quizIds.length === 0) return new Set();
  const keys = quizIds.map((id) => makeEntityKey(ownerId, `quiz:${id}`));
  const rows = await db.entities.bulkGet(keys);
  const available = new Set();
  rows.forEach((row, idx) => {
    if (row?.data) available.add(quizIds[idx]);
  });
  return available;
}
