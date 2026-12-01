import api from './api';

export const verificationService = {
  analyzeFile: async (formData) => {
    const res = await api.post('/verify/analyze', formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    });
    return res.data;
  },

  confirmImport: async (payload) => {
    const res = await api.post('/verify/confirm-import', payload);
    return res.data;
  },

  downloadReport: async (results, format = 'xlsx', filename = 'Email_Verification_Report') => {
    try {
      const res = await api.post(
        '/verify/download-report',
        { results, format, filename },
        { responseType: 'blob' }
      );

      if (res.data?.type === 'application/json') {
        const text = await res.data.text();
        const parsed = JSON.parse(text);
        throw new Error(parsed.message || 'Failed to generate report');
      }

      const blob = new Blob([res.data], {
        type: format === 'csv' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `${filename}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (err) {
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          throw new Error(parsed.message || 'Report download failed');
        } catch (inner) {
          if (inner.message && inner.message !== 'Report download failed') throw err;
          throw inner;
        }
      }
      throw err;
    }
  },

  verifySingle: async (data) => {
    const res = await api.post('/verify/single', data);
    return res.data;
  },

  reverifyContact: async (contactId) => {
    if (!contactId) throw new Error('Contact ID is required');
    const res = await api.post(`/verify/reverify/${contactId}`);
    return res.data;
  },

  checkDomainHealth: async (domain = '', dkimSelector = '') => {
    const res = await api.get('/verify/domain-health', {
      params: { domain: domain || undefined, dkimSelector: dkimSelector || undefined }
    });
    return res.data;
  }
};
