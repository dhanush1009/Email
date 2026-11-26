import api from './api';

export const analyticsService = {
  getDashboardStats: async (params = {}) => {
    const res = await api.get('/analytics/dashboard', { params });
    return res.data;
  },

  getCampaignAnalytics: async (campaignId) => {
    const res = await api.get(`/analytics/campaigns/${campaignId}`);
    return res.data;
  },

  getRecipientLogs: async (campaignId, params = {}) => {
    const res = await api.get(`/analytics/campaigns/${campaignId}/logs`, { params });
    return res.data;
  }
};
