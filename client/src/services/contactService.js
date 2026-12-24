import api from './api';

export const contactService = {
  getContacts: async (params = {}) => {
    const res = await api.get('/contacts', { params });
    return res.data;
  },

  getContact: async (id) => {
    const res = await api.get(`/contacts/${id}`);
    return res.data;
  },

  createContact: async (contactData) => {
    const res = await api.post('/contacts', contactData);
    return res.data;
  },

  updateContact: async (id, contactData) => {
    const res = await api.put(`/contacts/${id}`, contactData);
    return res.data;
  },

  deleteContact: async (id) => {
    const res = await api.delete(`/contacts/${id}`);
    return res.data;
  },

  deleteMultipleContacts: async (ids) => {
    const res = await api.post('/contacts/bulk-delete', { ids });
    return res.data;
  },

  reactivateContacts: async (ids) => {
    const res = await api.post('/contacts/reactivate', { ids });
    return res.data;
  },

  importContacts: async (formData) => {
    const res = await api.post('/contacts/import', formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    });
    return res.data;
  },

  getGroups: async () => {
    const res = await api.get('/contacts/groups');
    return res.data;
  },

  getCategoryStats: async () => {
    const res = await api.get('/contacts/categories/stats');
    return res.data;
  },

  createGroup: async (groupData) => {
    const res = await api.post('/contacts/groups', groupData);
    return res.data;
  },

  assignContactsToGroup: async (data) => {
    const res = await api.post('/contacts/assign-group', data);
    return res.data;
  },

  deleteGroup: async (id) => {
    const res = await api.delete(`/contacts/groups/${id}`);
    return res.data;
  }
};
