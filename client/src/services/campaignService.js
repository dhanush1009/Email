import api from './api';

export const campaignService = {
  getCampaigns: async (params = {}) => {
    const res = await api.get('/campaigns', { params });
    return res.data;
  },

  getCampaign: async (id) => {
    const res = await api.get(`/campaigns/${id}`);
    return res.data;
  },

  createCampaign: async (campaignData) => {
    const res = await api.post('/campaigns', campaignData);
    return res.data;
  },

  updateCampaign: async (id, campaignData) => {
    const res = await api.put(`/campaigns/${id}`, campaignData);
    return res.data;
  },

  deleteCampaign: async (id) => {
    const res = await api.delete(`/campaigns/${id}`);
    return res.data;
  },

  sendCampaign: async (id, options = {}) => {
    const res = await api.post(`/campaigns/${id}/send`, options);
    return res.data;
  },

  scheduleCampaign: async (id, scheduleData) => {
    const res = await api.post(`/campaigns/${id}/schedule`, scheduleData);
    return res.data;
  },

  cancelSchedule: async (id) => {
    const res = await api.post(`/campaigns/${id}/cancel`);
    return res.data;
  },

  pauseCampaign: async (id) => {
    const res = await api.post(`/campaigns/${id}/pause`);
    return res.data;
  },

  resumeCampaign: async (id) => {
    const res = await api.post(`/campaigns/${id}/resume`);
    return res.data;
  },

  sendTestEmail: async (idOrData, testRecipient) => {
    const res = await api.post('/campaigns/test-send', {
      campaign: typeof idOrData === 'object' ? idOrData : undefined,
      campaignId: typeof idOrData === 'string' ? idOrData : undefined,
      testRecipient
    });
    return res.data;
  },

  resendFailed: async (id) => {
    const res = await api.post(`/campaigns/${id}/resend-failed`);
    return res.data;
  },

  getAudienceSummary: async (params = {}) => {
    const res = await api.get('/campaigns/audience-summary', { params });
    return res.data;
  }
};
