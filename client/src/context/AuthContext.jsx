import { createContext, useContext, useState, useEffect } from 'react';
import api from '../services/api';
import { invalidateCache } from '../utils/cache';
import { refreshSyncSnapshot } from '../offline/syncQueue';
import { flushSyncQueue, resumeSyncAfterLogin } from '../offline/syncManager';

const AuthContext = createContext(null);

function readInitialAuth() {
  try {
    const token = localStorage.getItem('vq_token');
    const savedUser = localStorage.getItem('vq_user');
    if (savedUser) {
      const parsed = JSON.parse(savedUser);
      if (parsed?._id) {
        return { user: parsed, expired: !token };
      }
      localStorage.removeItem('vq_token');
      localStorage.removeItem('vq_user');
    }
  } catch {
    localStorage.removeItem('vq_token');
    localStorage.removeItem('vq_user');
  }
  return { user: null, expired: false };
}

export function AuthProvider({ children }) {
  const [initialAuth] = useState(readInitialAuth);
  const [user, setUser] = useState(initialAuth.user);
  const [loading] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(initialAuth.expired);

  // Hydrate per-user offline queue on mount
  useEffect(() => {
    const ownerId = initialAuth.user?._id;
    if (!ownerId) return;
    const hasToken = Boolean(localStorage.getItem('vq_token'));
    void refreshSyncSnapshot(ownerId).then(() => {
      if (hasToken && navigator.onLine) {
        void flushSyncQueue();
      }
    });
  }, [initialAuth]);

  useEffect(() => {
    const onAuthExpired = () => {
      setSessionExpired(true);
      const savedUser = localStorage.getItem('vq_user');
      if (savedUser) {
        try {
          const parsed = JSON.parse(savedUser);
          if (parsed?._id) {
            void refreshSyncSnapshot(parsed._id);
          }
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('vq:auth-expired', onAuthExpired);
    return () => window.removeEventListener('vq:auth-expired', onAuthExpired);
  }, []);

  const login = async (email, password) => {
    invalidateCache();
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('vq_token', data.token);
    localStorage.setItem('vq_user', JSON.stringify(data));
    setSessionExpired(false);
    setUser(data);
    if (data?._id) {
      await resumeSyncAfterLogin(data._id);
    }
    return data;
  };

  const register = async (userData) => {
    invalidateCache();
    const { data } = await api.post('/auth/register', userData);
    localStorage.setItem('vq_token', data.token);
    localStorage.setItem('vq_user', JSON.stringify(data));
    setSessionExpired(false);
    setUser(data);
    if (data?._id) {
      await refreshSyncSnapshot(data._id);
    }
    return data;
  };

  const logout = () => {
    invalidateCache();
    localStorage.removeItem('vq_token');
    localStorage.removeItem('vq_user');
    setSessionExpired(false);
    setUser(null);
    void refreshSyncSnapshot(null);
  };

  const refreshUser = async () => {
    try {
      const { data } = await api.get('/auth/me');
      const token = localStorage.getItem('vq_token');
      const updated = { ...data, token };
      localStorage.setItem('vq_user', JSON.stringify(updated));
      setSessionExpired(false);
      setUser(updated);
    } catch (err) {
      if (err.response?.status === 401) {
        logout();
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, sessionExpired, login, register, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;
