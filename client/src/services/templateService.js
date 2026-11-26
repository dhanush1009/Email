import api from './api';

export const templateService = {
  getTemplates: async (params = {}) => {
    const res = await api.get('/templates', { params });
    return res.data;
  },

  getTemplate: async (id) => {
    const res = await api.get(`/templates/${id}`);
    return res.data;
  },

  createTemplate: async (templateData) => {
    const res = await api.post('/templates', templateData);
    return res.data;
  },

  updateTemplate: async (id, templateData) => {
    const res = await api.put(`/templates/${id}`, templateData);
    return res.data;
  },

  duplicateTemplate: async (id) => {
    const res = await api.post(`/templates/${id}/duplicate`);
    return res.data;
  },

  deleteTemplate: async (id) => {
    const res = await api.delete(`/templates/${id}`);
    return res.data;
  }
};
