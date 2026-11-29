import api from '../services/api';
import { invalidateCache } from '../utils/cache';
import db, { getActiveOwnerId } from './db';
import { checkServerConnectivity, markServerReachable, markServerUnreachable } from './networkStatus';
import {
  getOfflineEntity,
  setOfflineEntity,
  setSyncMeta,
  updateOfflineQuizAttempt,
} from './offlineStorage';
import {
  getIdMapping,
  markQueueAuthExpired,
  refreshSyncSnapshot,
  removeQueuedOperation,
  restoreAuthRequiredOperations,
  saveIdMapping,
  updateQueuedOperation,
} from './syncQueue';
import { reconcileCachedCollection, resolveKeepLocal } from './conflictResolver';

const MAX_RETRIES = 6;
const BASE_BACKOFF_MS = 2000;
const MAX_BACKOFF_MS = 5 * 60 * 1000;

let activeFlushPromise = null;
let retryTimerId = null;
let listenersInitialized = false;

function computeBackoffMs(retryCount) {
  const exp = Math.min(BASE_BACKOFF_MS * Math.pow(2, retryCount), MAX_BACKOFF_MS);
  const jitter = Math.floor(Math.random() * 500);
  return exp + jitter;
}

async function resolveTempIdsInUrl(ownerId, url) {
  const match = String(url).match(/(temp_[A-Za-z0-9_-]+)/g);
  if (!match) return { url, missingMapping: false };

  let resolvedUrl = url;
  for (const tempId of match) {
    const serverId = await getIdMapping(ownerId, tempId);
    if (!serverId) {
      return { url, missingMapping: true };
    }
    resolvedUrl = resolvedUrl.replaceAll(tempId, serverId);
  }
  return { url: resolvedUrl, missingMapping: false };
}

function scheduleNextRetry(items) {
  if (retryTimerId) {
    clearTimeout(retryTimerId);
    retryTimerId = null;
  }
  const now = Date.now();
  const nextDue = items
    .filter((i) => i.status === 'pending' && i.nextRetryAt > now)
    .sort((a, b) => a.nextRetryAt - b.nextRetryAt)[0];

  if (!nextDue) return;
  const delay = Math.max(500, nextDue.nextRetryAt - now);
  retryTimerId = setTimeout(() => {
    void flushSyncQueue();
  }, delay);
}

async function applyServerSuccessToCache(item, responseData) {
  const { ownerId, entityType, tempId, tempIdRef, cacheKey, method, invalidatePrefixes } = item;

  if (tempId && responseData?._id) {
    await saveIdMapping(ownerId, tempId, responseData._id);
  }

  if (entityType === 'attempt' && tempId) {
    await updateOfflineQuizAttempt(tempId, {
      syncStatus: 'synced',
      serverResult: responseData,
    });
  }

  if (cacheKey) {
    if (method === 'DELETE') {
      const targetId = tempIdRef || responseData?._id || item.url.split('/').pop();
      await reconcileCachedCollection(ownerId, cacheKey, { matchId: targetId, remove: true });
    } else if (entityType === 'doubt_reply' && responseData?._id) {
      await reconcileCachedCollection(ownerId, cacheKey, {
        matchId: responseData._id,
        replacement: responseData,
      });
    } else if (responseData && typeof responseData === 'object' && responseData._id) {
      const cached = await getOfflineEntity(cacheKey, ownerId);
      if (cached && Array.isArray(cached.data)) {
        await reconcileCachedCollection(ownerId, cacheKey, {
          matchId: tempId || tempIdRef || responseData._id,
          replacement: responseData,
        });
      }
    } else if (entityType === 'student_status' && responseData?._id) {
      const cached = await getOfflineEntity(cacheKey, ownerId);
      if (cached && Array.isArray(cached.data)) {
        const updated = cached.data.map((s) =>
          s._id === responseData._id
            ? { ...s, active: responseData.active, updatedAt: responseData.updatedAt, _syncStatus: undefined }
            : s
        );
        await setOfflineEntity(cacheKey, updated, { ownerId, synced: true });
      }
    }
  }

  for (const prefix of invalidatePrefixes || []) {
    invalidateCache(prefix);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vq:sync-updated', { detail: { operation: item, data: responseData } }));
  }
}

async function processSingleOperation(item) {
  const { ownerId } = item;

  const { url: resolvedUrl, missingMapping } = await resolveTempIdsInUrl(ownerId, item.url);
  if (missingMapping) {
    await updateQueuedOperation(
      item.seq,
      {
        status: 'failed',
        lastError: 'Parent record has not finished syncing yet.',
        errorCode: 'MISSING_PARENT',
      },
      ownerId
    );
    return { continueFlush: true };
  }

  await updateQueuedOperation(item.seq, { status: 'syncing' }, ownerId);

  const headers = {
    'X-Idempotency-Key': item.id,
  };
  if (item.expectedUpdatedAt) {
    headers['X-Expected-Updated-At'] = new Date(item.expectedUpdatedAt).toISOString();
  }

  try {
    const response = await api.request({
      method: item.method,
      url: resolvedUrl,
      data: item.payload ?? undefined,
      headers,
      // Custom flag tells api.js not to force-redirect during background sync
      skipAuthRedirect: true,
    });

    markServerReachable();
    await applyServerSuccessToCache(item, response.data);
    await removeQueuedOperation(item.seq, ownerId);
    return { continueFlush: true };
  } catch (err) {
    const status = err.response?.status;
    const data = err.response?.data;

    // Network failure / timeout / 502-504 upstream offline
    if (!err.response || err.code === 'ERR_NETWORK' || status >= 500) {
      markServerUnreachable();
      const nextRetryCount = (item.retryCount || 0) + 1;
      if (nextRetryCount > MAX_RETRIES) {
        await updateQueuedOperation(
          item.seq,
          {
            status: 'failed',
            retryCount: nextRetryCount,
            lastError: data?.message || 'Max retries reached while offline/unreachable.',
            errorCode: 'MAX_RETRIES',
          },
          ownerId
        );
        return { continueFlush: false };
      }

      const delay = computeBackoffMs(item.retryCount || 0);
      await updateQueuedOperation(
        item.seq,
        {
          status: 'pending',
          retryCount: nextRetryCount,
          nextRetryAt: Date.now() + delay,
          lastError: data?.message || 'Waiting for reliable server connection...',
          errorCode: 'NETWORK_RETRY',
        },
        ownerId
      );
      return { continueFlush: false };
    }

    // Expired JWT session -> pause safely without dropping pending operations
    if (status === 401) {
      await markQueueAuthExpired(ownerId);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vq:auth-expired'));
      }
      return { continueFlush: false };
    }

    // Server conflict or missing deleted record
    if (status === 409 || (status === 404 && data?.code === 'DELETED_CONFLICT')) {
      const errorCode = data?.code || (status === 404 ? 'DELETED_CONFLICT' : 'VERSION_CONFLICT');
      await updateQueuedOperation(
        item.seq,
        {
          status: 'conflict',
          errorCode,
          lastError: data?.message || 'Conflict detected with server record.',
          conflictData: {
            serverRecord: data?.serverRecord || null,
            localPayload: item.payload,
          },
        },
        ownerId
      );
      return { continueFlush: true };
    }

    // Client validation / authorization error (400 / 403 / 404 / 422)
    await updateQueuedOperation(
      item.seq,
      {
        status: 'failed',
        errorCode: data?.code || `HTTP_${status}`,
        lastError: data?.errors?.[0]?.message || data?.message || `Server rejected update (${status})`,
      },
      ownerId
    );
    return { continueFlush: true };
  }
}

/**
 * Flushes all due pending sync operations in FIFO order once server connectivity is verified.
 */
export async function flushSyncQueue({ force = false } = {}) {
  const ownerId = getActiveOwnerId();
  if (!ownerId) return { synced: 0, skipped: true };

  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async () => {
    try {
      const snapshot = await refreshSyncSnapshot(ownerId);
      if (snapshot.authExpired && !force) {
        return { synced: 0, authRequired: true };
      }

      const now = Date.now();
      const dueItems = snapshot.items.filter(
        (i) => i.status === 'pending' && (force || !i.nextRetryAt || i.nextRetryAt <= now)
      );

      if (dueItems.length === 0) {
        scheduleNextRetry(snapshot.items);
        return { synced: 0 };
      }

      const reachable = await checkServerConnectivity();
      if (!reachable) {
        scheduleNextRetry(snapshot.items);
        return { synced: 0, offline: true };
      }

      let syncedCount = 0;
      for (const item of dueItems) {
        // Re-read row in case it was resolved or removed during loop
        const current = await db.syncQueue.get(item.seq);
        if (!current || current.status !== 'pending') continue;

        const { continueFlush } = await processSingleOperation(current);
        const stillThere = await db.syncQueue.get(item.seq);
        if (!stillThere) {
          syncedCount += 1;
        }
        if (!continueFlush) break;
      }

      if (syncedCount > 0) {
        await setSyncMeta('lastSyncedAt', Date.now(), ownerId);
      }

      const afterSnapshot = await refreshSyncSnapshot(ownerId);
      scheduleNextRetry(afterSnapshot.items);
      return { synced: syncedCount };
    } finally {
      activeFlushPromise = null;
    }
  })();

  return activeFlushPromise;
}

export async function retryOperationNow(seq) {
  const ownerId = getActiveOwnerId();
  if (!ownerId) return;
  await updateQueuedOperation(
    seq,
    { status: 'pending', retryCount: 0, nextRetryAt: 0, lastError: null, errorCode: null },
    ownerId
  );
  return flushSyncQueue({ force: true });
}

export async function forceOverwriteAndSync(queueItem) {
  await resolveKeepLocal(queueItem);
  return flushSyncQueue({ force: true });
}

export async function resumeSyncAfterLogin(ownerId = getActiveOwnerId()) {
  if (!ownerId) return;
  await restoreAuthRequiredOperations(ownerId);
  return flushSyncQueue({ force: true });
}

/**
 * Registers foreground, reconnect, focus, and Service Worker Background Sync listeners.
 */
export function initSyncManager() {
  if (listenersInitialized || typeof window === 'undefined') return;
  listenersInitialized = true;

  void refreshSyncSnapshot();

  window.addEventListener('online', () => {
    void flushSyncQueue({ force: true });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      void flushSyncQueue();
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'VQ_TRIGGER_SYNC') {
        void flushSyncQueue({ force: true });
      }
    });
  }
}
