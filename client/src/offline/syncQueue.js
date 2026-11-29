import db, { assertNoSecrets, getActiveOwnerId } from './db';
import { getSyncMeta, setSyncMeta } from './offlineStorage';

const listeners = new Set();

let snapshot = {
  ownerId: null,
  items: [],
  pendingCount: 0,
  syncingCount: 0,
  failedCount: 0,
  conflictCount: 0,
  authRequiredCount: 0,
  totalActionableCount: 0,
  lastSyncedAt: null,
  authExpired: false,
};

function createOperationId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `op_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function emitSnapshot(next) {
  snapshot = next;
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function getSyncQueueSnapshot() {
  return snapshot;
}

export function subscribeSyncQueue(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Recomputes cached snapshot from IndexedDB for the active user.
 */
export async function refreshSyncSnapshot(ownerId = getActiveOwnerId()) {
  if (!ownerId) {
    emitSnapshot({
      ownerId: null,
      items: [],
      pendingCount: 0,
      syncingCount: 0,
      failedCount: 0,
      conflictCount: 0,
      authRequiredCount: 0,
      totalActionableCount: 0,
      lastSyncedAt: null,
      authExpired: false,
    });
    return snapshot;
  }

  const [items, lastSyncedAt, authExpired] = await Promise.all([
    db.syncQueue.where('ownerId').equals(ownerId).sortBy('seq'),
    getSyncMeta('lastSyncedAt', ownerId),
    getSyncMeta('authExpired', ownerId),
  ]);

  let pendingCount = 0;
  let syncingCount = 0;
  let failedCount = 0;
  let conflictCount = 0;
  let authRequiredCount = 0;

  for (const item of items) {
    if (item.status === 'pending') pendingCount += 1;
    else if (item.status === 'syncing') syncingCount += 1;
    else if (item.status === 'failed') failedCount += 1;
    else if (item.status === 'conflict') conflictCount += 1;
    else if (item.status === 'auth_required') authRequiredCount += 1;
  }

  emitSnapshot({
    ownerId,
    items,
    pendingCount,
    syncingCount,
    failedCount,
    conflictCount,
    authRequiredCount,
    totalActionableCount: items.length,
    lastSyncedAt: lastSyncedAt || null,
    authExpired: Boolean(authExpired),
  });

  return snapshot;
}

/**
 * Persists a new mutation operation into IndexedDB queue.
 * Never persists passwords or auth tokens.
 */
export async function enqueueOperation({
  ownerId = getActiveOwnerId(),
  entityType,
  actionLabel,
  method,
  url,
  payload = null,
  expectedUpdatedAt = null,
  tempId = null,
  tempIdRef = null,
  cacheKey = null,
  invalidatePrefixes = [],
}) {
  if (!ownerId) {
    throw new Error('Authentication required to save offline changes');
  }

  if (payload) {
    assertNoSecrets(payload);
  }

  const now = Date.now();

  // If deleting a locally created unsynced record, cancel its pending queue operations directly
  if (method.toUpperCase() === 'DELETE' && tempIdRef && String(tempIdRef).startsWith('temp_')) {
    const related = await db.syncQueue
      .where('ownerId')
      .equals(ownerId)
      .filter((op) => op.tempId === tempIdRef || op.tempIdRef === tempIdRef)
      .toArray();
    if (related.length > 0) {
      await db.syncQueue.bulkDelete(related.map((op) => op.seq));
      await refreshSyncSnapshot(ownerId);
      return { cancelledLocalOnly: true, operation: null };
    }
  }

  const entry = {
    id: createOperationId(),
    ownerId,
    entityType,
    actionLabel: actionLabel || `${method} ${url}`,
    method: method.toUpperCase(),
    url,
    payload: payload ? JSON.parse(JSON.stringify(payload)) : null,
    expectedUpdatedAt: expectedUpdatedAt || null,
    tempId: tempId || null,
    tempIdRef: tempIdRef || null,
    cacheKey: cacheKey || null,
    invalidatePrefixes,
    status: 'pending',
    retryCount: 0,
    nextRetryAt: 0,
    lastError: null,
    errorCode: null,
    conflictData: null,
    createdAt: now,
    updatedAt: now,
  };

  const seq = await db.syncQueue.add(entry);
  await refreshSyncSnapshot(ownerId);

  // Ask browser Background Sync API (Android Chrome) to wake up when connected
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      if (reg && 'sync' in reg) {
        await reg.sync.register('vq-sync-queue');
      }
    } catch {
      // Background Sync unsupported or blocked; foreground sync handles fallback automatically
    }
  }

  return { cancelledLocalOnly: false, operation: { ...entry, seq } };
}

export async function updateQueuedOperation(seq, patch, ownerId = getActiveOwnerId()) {
  await db.syncQueue.update(seq, { ...patch, updatedAt: Date.now() });
  await refreshSyncSnapshot(ownerId);
}

export async function removeQueuedOperation(seq, ownerId = getActiveOwnerId()) {
  await db.syncQueue.delete(seq);
  await refreshSyncSnapshot(ownerId);
}

export async function saveIdMapping(ownerId, tempId, serverId) {
  if (!ownerId || !tempId || !serverId) return;
  await db.idMap.put({
    key: `${ownerId}:${tempId}`,
    ownerId,
    tempId: String(tempId),
    serverId: String(serverId),
    createdAt: Date.now(),
  });
}

export async function getIdMapping(ownerId, tempId) {
  if (!ownerId || !tempId) return null;
  const row = await db.idMap.get(`${ownerId}:${tempId}`);
  return row ? row.serverId : null;
}

export async function markQueueAuthExpired(ownerId = getActiveOwnerId()) {
  if (!ownerId) return;
  const rows = await db.syncQueue
    .where('ownerId')
    .equals(ownerId)
    .filter((r) => r.status === 'pending' || r.status === 'syncing')
    .toArray();
  await Promise.all([
    ...rows.map((r) =>
      db.syncQueue.update(r.seq, {
        status: 'auth_required',
        lastError: 'Session expired. Sign in again to synchronize.',
        updatedAt: Date.now(),
      })
    ),
    setSyncMeta('authExpired', true, ownerId),
  ]);
  await refreshSyncSnapshot(ownerId);
}

export async function restoreAuthRequiredOperations(ownerId = getActiveOwnerId()) {
  if (!ownerId) return;
  const rows = await db.syncQueue
    .where('ownerId')
    .equals(ownerId)
    .filter((r) => r.status === 'auth_required')
    .toArray();
  await Promise.all([
    ...rows.map((r) =>
      db.syncQueue.update(r.seq, {
        status: 'pending',
        nextRetryAt: 0,
        lastError: null,
        updatedAt: Date.now(),
      })
    ),
    setSyncMeta('authExpired', false, ownerId),
  ]);
  await refreshSyncSnapshot(ownerId);
}
