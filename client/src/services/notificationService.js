import api from './api';

export const notificationService = {
  getNotifications: async (limit = 30) => {
    const res = await api.get('/notifications', { params: { limit } });
    return res.data;
  },

  getUnreadCount: async () => {
    const res = await api.get('/notifications/unread-count');
    return res.data?.unreadCount ?? 0;
  },

  getSseTicket: async () => {
    const res = await api.post('/notifications/sse-ticket');
    return res.data?.ticket;
  },

  markAsRead: async (id) => {
    if (!id) throw new Error('Notification ID is required');
    const res = await api.put(`/notifications/${id}/read`);
    return res.data;
  },

  markAllAsRead: async () => {
    const res = await api.put('/notifications/read-all');
    return res.data;
  },

  deleteNotification: async (id) => {
    if (!id) throw new Error('Notification ID is required');
    const res = await api.delete(`/notifications/${id}`);
    return res.data;
  },

  testBlockedNotification: async (payload = {}) => {
    const res = await api.post('/notifications/test-blocked', payload);
    return res.data;
  }
};
