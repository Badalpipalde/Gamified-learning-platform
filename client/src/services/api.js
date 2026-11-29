import axios from 'axios';
import { markServerReachable, markServerUnreachable } from '../offline/networkStatus';

export const API_BASE_URL =
  import.meta.env?.VITE_API_URL ||
  (window.location.hostname === 'localhost' ? 'http://localhost:5000/api' : '/api');

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach JWT token to every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('vq_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Track real connectivity & handle expired auth without discarding pending offline sync data
api.interceptors.response.use(
  (response) => {
    markServerReachable();
    return response;
  },
  (error) => {
    if (!error.response || error.code === 'ERR_NETWORK') {
      markServerUnreachable();
    } else if (error.response?.status === 401) {
      const requestUrl = error.config?.url || '';
      const isAuthCredentialCall =
        requestUrl.includes('/auth/login') || requestUrl.includes('/auth/register');

      if (!isAuthCredentialCall) {
        localStorage.removeItem('vq_token');
        window.dispatchEvent(new CustomEvent('vq:auth-expired'));

        // Keep user on current screen if background sync explicitly opts out of redirect
        if (!error.config?.skipAuthRedirect && !window.location.pathname.includes('/login')) {
          localStorage.removeItem('vq_user');
          window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;
