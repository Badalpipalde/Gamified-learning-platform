import api from './api';
import db, { getActiveOwnerId } from '../offline/db';
import { markServerReachable, markServerUnreachable } from '../offline/networkStatus';
import { getOfflineEntity, setOfflineEntity, updateOfflineEntity } from '../offline/offlineStorage';
import { enqueueOperation } from '../offline/syncQueue';
import { flushSyncQueue } from '../offline/syncManager';
import { resolveDiscardOperation } from '../offline/conflictResolver';
import { getCached, setCached } from '../utils/cache';

export function isNetworkOfflineError(err) {
  return !err?.response || err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED';
}

/**
 * Offline-first GET helper:
 * 1. Hydrates instantly from in-memory SWR cache or IndexedDB (`Dexie`).
 * 2. Fetches fresh data from Express API when possible and persists it in both caches.
 * 3. Falls back cleanly to IndexedDB when offline or server unreachable.
 */
export async function fetchWithOfflineCache(
  cacheKey,
  url,
  {
    ownerId = getActiveOwnerId(),
    entityType = 'collection',
    maxAgeMs = 60_000,
    onHydrate = null,
  } = {}
) {
  const mem = getCached(cacheKey, maxAgeMs);
  if (mem?.data && typeof onHydrate === 'function') {
    onHydrate(mem.data, { source: 'memory', stale: mem.stale });
  } else if (ownerId) {
    const idbEntry = await getOfflineEntity(cacheKey, ownerId);
    if (idbEntry?.data !== undefined) {
      setCached(cacheKey, idbEntry.data);
      if (typeof onHydrate === 'function') {
        onHydrate(idbEntry.data, { source: 'indexeddb', updatedAt: idbEntry.updatedAt });
      }
    }
  }

  // Avoid hitting network when browser explicitly reports offline and cached data exists
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const idbEntry = ownerId ? await getOfflineEntity(cacheKey, ownerId) : null;
    if (mem?.data !== undefined) {
      return { data: mem.data, offline: true, fromCache: true };
    }
    if (idbEntry?.data !== undefined) {
      return { data: idbEntry.data, offline: true, fromCache: true };
    }
    throw new Error('You are offline and this data has not been cached yet.');
  }

  try {
    const { data } = await api.get(url);
    markServerReachable();
    setCached(cacheKey, data);
    if (ownerId) {
      await setOfflineEntity(cacheKey, data, { ownerId, entityType, synced: true });
    }
    return { data, offline: false, fromCache: false };
  } catch (err) {
    if (isNetworkOfflineError(err)) {
      markServerUnreachable();
      const idbEntry = ownerId ? await getOfflineEntity(cacheKey, ownerId) : null;
      if (idbEntry?.data !== undefined) {
        setCached(cacheKey, idbEntry.data);
        return { data: idbEntry.data, offline: true, fromCache: true };
      }
      if (mem?.data !== undefined) {
        return { data: mem.data, offline: true, fromCache: true };
      }
    }
    throw err;
  }
}

/**
 * Performs an optimistic local mutation stored in Dexie + syncQueue and triggers background/online sync.
 * Ensures UI updates immediately even offline without losing pending changes.
 */
export async function mutateOfflineFirst({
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
  optimisticUpdate = null,
  defaultCacheValue = [],
}) {
  if (!ownerId) {
    throw new Error('Authentication required');
  }

  let updatedLocalData = null;
  if (cacheKey && typeof optimisticUpdate === 'function') {
    updatedLocalData = await updateOfflineEntity(cacheKey, optimisticUpdate, {
      ownerId,
      entityType,
      defaultValue: defaultCacheValue,
    });
  }

  const { cancelledLocalOnly, operation } = await enqueueOperation({
    ownerId,
    entityType,
    actionLabel,
    method,
    url,
    payload,
    expectedUpdatedAt,
    tempId,
    tempIdRef,
    cacheKey,
    invalidatePrefixes,
  });

  if (cancelledLocalOnly) {
    return { queued: false, cancelledLocalOnly: true, data: updatedLocalData };
  }

  // Trigger immediate foreground sync if network appears up; otherwise stays safely pending in Dexie
  if (typeof navigator === 'undefined' || navigator.onLine) {
    const result = await flushSyncQueue({ force: true });
    const remainingOp = operation?.seq ? await db.syncQueue.get(operation.seq) : null;

    // If an immediate online call was rejected by validation/auth rules, roll back local optimistic state and surface error
    if (remainingOp?.status === 'failed') {
      const errMsg = remainingOp.lastError || 'Request rejected by server';
      await resolveDiscardOperation(remainingOp);
      const err = new Error(errMsg);
      err.validationRejected = true;
      throw err;
    }

    const postEntry = cacheKey ? await getOfflineEntity(cacheKey, ownerId) : null;
    return {
      queued: Boolean(remainingOp),
      syncedImmediately: !remainingOp && result.synced >= 0,
      conflict: remainingOp?.status === 'conflict',
      operation: remainingOp || operation,
      data: postEntry?.data ?? updatedLocalData,
    };
  }

  return {
    queued: true,
    syncedImmediately: false,
    operation,
    data: updatedLocalData,
  };
}
