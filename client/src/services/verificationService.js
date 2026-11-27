import api from './api';

export const verificationService = {
  /**
   * Upload & analyze Excel or CSV for email verification & spam risk
   */
  analyzeFile: async (formData) => {
    const res = await api.post('/verify/analyze', formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    });
    return res.data;
  },

  /**
   * Confirm import of approved verified contacts
   */
  confirmImport: async (payload) => {
    const res = await api.post('/verify/confirm-import', payload);
    return res.data;
  },

  /**
   * Download Excel or CSV verification report
   */
  downloadReport: async (results, format = 'xlsx', filename = 'Email_Verification_Report') => {
    const res = await api.post(
      '/verify/download-report',
      { results, format, filename },
      { responseType: 'blob' }
    );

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
  },

  /**
   * Verify a single email on demand
   */
  verifySingle: async (data) => {
    const res = await api.post('/verify/single', data);
    return res.data;
  },

  /**
   * Re-verify an existing contact in the database
   */
  reverifyContact: async (contactId) => {
    const res = await api.post(`/verify/reverify/${contactId}`);
    return res.data;
  }
};
