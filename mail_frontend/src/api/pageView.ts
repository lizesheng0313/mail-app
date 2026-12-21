import api from '@/services/api'

// Keep public page tracking independent of the admin reports bundle.
export const postPageView = (payload: {
  page: string
  user_agent: string
  session_id: string
  visitor_id: string
  client_platform: string
  landing_source?: string
}) => api.post('/monitoring/page-view', payload)
