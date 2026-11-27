import api from './api';

export const replyService = {
  getStats: async () => {
    const res = await api.get('/replies/stats');
    return res.data;
  },

  getRecipients: async (params = {}) => {
    const res = await api.get('/replies/recipients', { params });
    return res.data;
  },

  getConversation: async (logId) => {
    const res = await api.get(`/replies/conversation/${logId}`);
    return res.data;
  },

  syncMailbox: async () => {
    const res = await api.post('/replies/sync');
    return res.data;
  },

  simulateReply: async (data) => {
    const res = await api.post('/replies/simulate', data);
    return res.data;
  },

  cancelFollowUp: async (logId) => {
    const res = await api.post(`/replies/cancel-followup/${logId}`);
    return res.data;
  },

  triggerFollowUpRun: async () => {
    const res = await api.post('/replies/trigger-run');
    return res.data;
  },

  sendManualReply: async (data) => {
    const res = await api.post('/replies/send-manual-reply', data);
    return res.data;
  }
};
