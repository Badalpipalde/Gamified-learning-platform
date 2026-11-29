import { useSyncExternalStore } from 'react';
import { getSyncQueueSnapshot, subscribeSyncQueue } from '../offline/syncQueue';

export function useSyncStatus() {
  return useSyncExternalStore(subscribeSyncQueue, getSyncQueueSnapshot, getSyncQueueSnapshot);
}

export default useSyncStatus;
