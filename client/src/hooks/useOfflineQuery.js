import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchWithOfflineCache } from '../services/offlineApi';
import { getCached } from '../utils/cache';
import { getActiveOwnerId } from '../offline/db';

/**
 * Offline-first data fetching hook backed by in-memory SWR cache + Dexie IndexedDB.
 * Re-hydrates automatically when background sync completes ('vq:sync-updated').
 */
export function useOfflineQuery(
  cacheKey,
  url,
  {
    enabled = true,
    entityType = 'collection',
    maxAgeMs = 60_000,
    initialData = null,
  } = {}
) {
  const mem = enabled && cacheKey ? getCached(cacheKey, maxAgeMs) : null;
  const [data, setData] = useState(() => mem?.data ?? initialData);
  const [loading, setLoading] = useState(() => (enabled ? !mem?.data : false));
  const [error, setError] = useState('');
  const [fromCache, setFromCache] = useState(false);
  const hasDataRef = useRef(Boolean(mem?.data ?? initialData));

  const refetch = useCallback(async () => {
    if (!enabled || !cacheKey || !url) {
      return null;
    }

    const ownerId = getActiveOwnerId();
    try {
      const result = await fetchWithOfflineCache(cacheKey, url, {
        ownerId,
        entityType,
        maxAgeMs,
        onHydrate: (cachedData) => {
          hasDataRef.current = Boolean(cachedData);
          setData(cachedData);
          setLoading(false);
        },
      });
      hasDataRef.current = Boolean(result.data);
      setData(result.data);
      setFromCache(Boolean(result.fromCache));
      setError('');
      return result.data;
    } catch (err) {
      if (!hasDataRef.current) {
        setError(err.response?.data?.message || err.message || 'Failed to load data');
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [enabled, cacheKey, url, entityType, maxAgeMs]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const t = setTimeout(() => {
      if (active) void refetch();
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [enabled, refetch]);

  useEffect(() => {
    if (!enabled) return;
    const onSynced = () => {
      void refetch();
    };
    window.addEventListener('vq:sync-updated', onSynced);
    return () => window.removeEventListener('vq:sync-updated', onSynced);
  }, [enabled, refetch]);

  return { data, setData, loading, error, fromCache, refetch };
}

export default useOfflineQuery;
