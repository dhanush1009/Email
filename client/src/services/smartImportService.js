import api from './api';

export const smartImportService = {
  analyzeUpload: async (formData) => {
    const res = await api.post('/smart-import/analyze', formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    });
    return res.data;
  },

  confirmImport: async (data) => {
    const res = await api.post('/smart-import/confirm', data);
    return res.data;
  }
};
