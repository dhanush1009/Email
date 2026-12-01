import api from './api';

export const analyticsService = {
  getDashboardStats: async (params = {}) => {
    const res = await api.get('/analytics/dashboard', { params });
    return res.data;
  },

  getCampaignAnalytics: async (campaignId) => {
    if (!campaignId) throw new Error('Campaign ID is required');
    const res = await api.get(`/analytics/campaigns/${campaignId}`);
    return res.data;
  },

  getRecipientLogs: async (campaignId, params = {}) => {
    if (!campaignId) throw new Error('Campaign ID is required');
    const res = await api.get(`/analytics/campaigns/${campaignId}/logs`, { params });
    return res.data;
  },

  getSystemHealth: async () => {
    const res = await api.get('/health');
    return res.data;
  }
};
