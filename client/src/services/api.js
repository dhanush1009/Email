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

const SENSITIVE_LOG_KEYS = /token|password|pass|secret|apikey|authorization/i;

const sanitizeForConsole = (value, depth = 0) => {
  if (depth > 3 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const preview = value.slice(0, 5).map((item) => sanitizeForConsole(item, depth + 1));
    return value.length > 5 ? [...preview, `...(${value.length - 5} more)`] : preview;
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    clean[k] = SENSITIVE_LOG_KEYS.test(k) ? '[REDACTED]' : sanitizeForConsole(v, depth + 1);
  }
  return clean;
};

// Response interceptor: log API responses safely to Console & sync 401 expiry with AuthContext
api.interceptors.response.use(
  (response) => {
    const method = String(response.config?.method || 'GET').toUpperCase();
    const url = response.config?.url || '';
    console.log(`[API ${method} ${response.status}] ${url}`, sanitizeForConsole(response.data));
    return response;
  },
  (error) => {
    const method = String(error.config?.method || 'GET').toUpperCase();
    const url = error.config?.url || '';
    const status = error.response?.status || 'ERR';
    console.error(`[API ${method} ${status}] ${url}`, sanitizeForConsole(error.response?.data || error.message));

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
