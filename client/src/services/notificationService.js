import api from './api';

export const notificationService = {
  getNotifications: async (limit = 30) => {
    const res = await api.get(`/notifications?limit=${limit}`);
    return res.data;
  },

  getUnreadCount: async () => {
    const res = await api.get('/notifications/unread-count');
    return res.data.unreadCount;
  },

  markAsRead: async (id) => {
    const res = await api.patch(`/notifications/${id}/read`);
    return res.data;
  },

  markAllAsRead: async () => {
    const res = await api.patch('/notifications/mark-all-read');
    return res.data;
  },

  deleteNotification: async (id) => {
    const res = await api.delete(`/notifications/${id}`);
    return res.data;
  },

  testBlockedNotification: async (payload = {}) => {
    const res = await api.post('/notifications/test-blocked', payload);
    return res.data;
  }
};
