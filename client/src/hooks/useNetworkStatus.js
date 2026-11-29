import { useSyncExternalStore } from 'react';
import { getNetworkSnapshot, subscribeNetworkStatus } from '../offline/networkStatus';

export function useNetworkStatus() {
  return useSyncExternalStore(subscribeNetworkStatus, getNetworkSnapshot, getNetworkSnapshot);
}

export default useNetworkStatus;
