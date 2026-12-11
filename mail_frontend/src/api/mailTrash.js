import api from '@/services/api'

const headers = (token) => token ? { headers: { 'X-Guest-Mailbox-Token': token } } : {}
export const trashAPI = {
  getTrash: (params, token = '') => api.get('/unified-emails/trash', { params, ...headers(token) }),
  getTrashEmail: (id, params, token = '') => api.get(`/unified-emails/trash/${id}`, { params, ...headers(token) }),
  restoreEmail: (id, data, token = '') => api.put(`/unified-emails/emails/${id}/restore`, data, headers(token))
}
