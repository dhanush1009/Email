import axios from 'axios';

const resolveApiBaseUrl = () => {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (import.meta.env.PROD && typeof window !== 'undefined' && window.location.hostname !== 'email.onvoroa.com') {
    return 'https://email.onvoroa.com/api';
  }
  return '/api';
};

export const API_BASE_URL = resolveApiBaseUrl();

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor: attach JWT token if present
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('mailflow_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: sync 401 expiry cleanly with AuthContext
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      const isAuthRoute =
        window.location.pathname.startsWith('/login') ||
        window.location.pathname.startsWith('/register');
      if (!isAuthRoute) {
        localStorage.removeItem('mailflow_token');
        localStorage.removeItem('mailflow_user');
        window.dispatchEvent(new Event('mailflow:auth-expired'));
      }
    }
    return Promise.reject(error);
  }
);

export default api;
