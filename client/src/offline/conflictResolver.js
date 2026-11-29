import { invalidateCache } from '../utils/cache';
import { getOfflineEntity, setOfflineEntity, updateOfflineQuizAttempt } from './offlineStorage';
import { removeQueuedOperation, updateQueuedOperation } from './syncQueue';

function createFreshId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `op_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function dispatchSyncUpdated(detail = {}) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vq:sync-updated', { detail }));
  }
}

/**
 * Replaces, updates, or removes an item inside cached entity collections after sync or conflict resolution.
 */
export async function reconcileCachedCollection(
  ownerId,
  cacheKey,
  { matchId, replacement = null, remove = false }
) {
  if (!ownerId || !cacheKey) return;
  const cached = await getOfflineEntity(cacheKey, ownerId);
  if (!cached || !Array.isArray(cached.data)) return;

  let nextList;
  if (remove) {
    nextList = cached.data.filter((row) => row?._id !== matchId && row?._tempId !== matchId);
  } else if (replacement) {
    let found = false;
    nextList = cached.data.map((row) => {
      if (row?._id === matchId || row?._tempId === matchId) {
        found = true;
        return replacement;
      }
      return row;
    });
    if (!found) {
      nextList = [replacement, ...nextList];
    }
  } else {
    nextList = cached.data;
  }

  await setOfflineEntity(cacheKey, nextList, { ownerId, synced: true });
}

/**
 * Discards conflicting local edits and accepts the authoritative server record.
 */
export async function resolveKeepServer(queueItem) {
  const { ownerId, cacheKey, tempId, tempIdRef, entityType, errorCode, conflictData } = queueItem;
  const serverRecord = conflictData?.serverRecord || null;
  const targetId = serverRecord?._id || tempId || tempIdRef || extractRecordIdFromUrl(queueItem.url);

  if (cacheKey) {
    if (errorCode === 'DELETED_CONFLICT' || !serverRecord) {
      await reconcileCachedCollection(ownerId, cacheKey, { matchId: targetId, remove: true });
    } else {
      await reconcileCachedCollection(ownerId, cacheKey, {
        matchId: targetId,
        replacement: serverRecord,
      });
    }
  }

  if (entityType === 'attempt' && tempId) {
    await updateOfflineQuizAttempt(tempId, { syncStatus: 'failed' });
  }

  for (const prefix of queueItem.invalidatePrefixes || []) {
    invalidateCache(prefix);
  }

  await removeQueuedOperation(queueItem.seq, ownerId);
  dispatchSyncUpdated({ resolved: 'keep_server', queueItem });
}

/**
 * Re-queues a conflicting update using the latest server updatedAt timestamp.
 */
export async function resolveKeepLocal(queueItem) {
  const serverRecord = queueItem.conflictData?.serverRecord;
  if (!serverRecord?.updatedAt || queueItem.errorCode === 'CONFLICT_CLOSED' || queueItem.errorCode === 'DELETED_CONFLICT') {
    throw new Error('Cannot force overwrite because the record is closed or deleted on the server');
  }

  await updateQueuedOperation(
    queueItem.seq,
    {
      id: createFreshId(),
      expectedUpdatedAt: serverRecord.updatedAt,
      status: 'pending',
      retryCount: 0,
      nextRetryAt: 0,
      lastError: null,
      errorCode: null,
      conflictData: null,
    },
    queueItem.ownerId
  );

  dispatchSyncUpdated({ resolved: 'keep_local', queueItem });
}

/**
 * Discards any pending/failed operation and cleans optimistic local state when applicable.
 */
export async function resolveDiscardOperation(queueItem) {
  const { ownerId, cacheKey, tempId, method, entityType } = queueItem;

  if (entityType === 'attempt' && tempId) {
    await updateOfflineQuizAttempt(tempId, { syncStatus: 'discarded' });
  } else if (cacheKey && tempId && method === 'POST') {
    await reconcileCachedCollection(ownerId, cacheKey, { matchId: tempId, remove: true });
  } else if (cacheKey && tempIdRef && entityType === 'doubt_reply') {
    const cached = await getOfflineEntity(cacheKey, ownerId);
    if (cached && Array.isArray(cached.data)) {
      const cleaned = cached.data.map((d) => ({
        ...d,
        replies: Array.isArray(d.replies)
          ? d.replies.filter((r) => r._id !== tempId && r._tempId !== tempId)
          : [],
      }));
      await setOfflineEntity(cacheKey, cleaned, { ownerId, synced: false });
    }
  }

  for (const prefix of queueItem.invalidatePrefixes || []) {
    invalidateCache(prefix);
  }

  await removeQueuedOperation(queueItem.seq, ownerId);
  dispatchSyncUpdated({ resolved: 'discard', queueItem });
}

function extractRecordIdFromUrl(url = '') {
  const parts = String(url).split('/').filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!['replies', 'status', 'activate', 'deactivate'].includes(parts[i])) {
      return parts[i];
    }
  }
  return null;
}
