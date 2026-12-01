import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

const sanitizeUserForStorage = (u) => {
  if (!u || typeof u !== 'object') return null;
  const safeSmtp = u.smtpSettings
    ? {
        host: u.smtpSettings.host || '',
        port: u.smtpSettings.port || 587,
        user: u.smtpSettings.user || '',
        hasPass: Boolean(u.smtpSettings.hasPass),
        fromEmail: u.smtpSettings.fromEmail || '',
        fromName: u.smtpSettings.fromName || '',
        dailyLimit: u.smtpSettings.dailyLimit || 400,
        hourlyLimit: u.smtpSettings.hourlyLimit || 80
      }
    : undefined;

  return {
    id: u.id || u._id,
    _id: u._id || u.id,
    name: u.name,
    email: u.email,
    company: u.company,
    role: u.role,
    smtpSettings: safeSmtp,
    imapSettings: u.imapSettings,
    hasBrevoApiKey: Boolean(u.hasBrevoApiKey)
  };
};

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => localStorage.getItem('mailflow_token') || null);
  const [user, setUser] = useState(() => {
    if (!localStorage.getItem('mailflow_token')) {
      localStorage.removeItem('mailflow_user');
      return null;
    }
    try {
      const saved = localStorage.getItem('mailflow_user');
      return saved ? sanitizeUserForStorage(JSON.parse(saved)) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    localStorage.removeItem('mailflow_token');
    localStorage.removeItem('mailflow_user');
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    const handleExpired = () => logout();
    window.addEventListener('mailflow:auth-expired', handleExpired);
    return () => window.removeEventListener('mailflow:auth-expired', handleExpired);
  }, [logout]);

  useEffect(() => {
    const verifyAuth = async () => {
      const savedToken = localStorage.getItem('mailflow_token');
      if (!savedToken) {
        logout();
        setLoading(false);
        return;
      }

      try {
        const res = await api.get('/auth/me');
        if (res.data?.user) {
          const clean = sanitizeUserForStorage(res.data.user);
          setUser(clean);
          localStorage.setItem('mailflow_user', JSON.stringify(clean));
        }
      } catch (err) {
        console.warn('Session verify failed:', err.message);
        if (err.response?.status === 401) {
          logout();
        }
      }
      setLoading(false);
    };

    verifyAuth();
  }, [logout]);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    const { token: receivedToken, user: receivedUser } = res.data;
    const clean = sanitizeUserForStorage(receivedUser);
    localStorage.setItem('mailflow_token', receivedToken);
    localStorage.setItem('mailflow_user', JSON.stringify(clean));
    setToken(receivedToken);
    setUser(clean);
    return clean;
  };

  const register = async (name, email, password, company) => {
    const res = await api.post('/auth/register', { name, email, password, company });
    const { token: receivedToken, user: receivedUser } = res.data;
    const clean = sanitizeUserForStorage(receivedUser);
    localStorage.setItem('mailflow_token', receivedToken);
    localStorage.setItem('mailflow_user', JSON.stringify(clean));
    setToken(receivedToken);
    setUser(clean);
    return clean;
  };

  const updateProfile = async (updates) => {
    const res = await api.put('/auth/profile', updates);
    if (res.data?.user) {
      const clean = sanitizeUserForStorage(res.data.user);
      setUser(clean);
      localStorage.setItem('mailflow_user', JSON.stringify(clean));
      return clean;
    }
    return null;
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
