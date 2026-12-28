import axios from 'axios'

const getApiBaseUrl = () => {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return '/api';
  }
  return 'http://localhost:3001/api';
};

const API_BASE_URL = getApiBaseUrl();

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
})

export interface User {
  id: number
  email: string
  firstName: string
  lastName: string
  avatar_url?: string
  phone?: string
  role?: string
}

// === SERVICES ADRESSES ===
export interface Address {
  id: number
  name?: string
  street: string
  quartier: string
  city: string
  country: string
  whatsapp?: string
  note?: string
  coordinates?: { lat: number; lng: number } | string | null
  reference_point?: string
  is_default: boolean
}

export const addressService = {
  getAll: async () => {
    const response = await api.get('/addresses')
    return response.data
  },
  create: async (data: Partial<Address>) => {
    const response = await api.post('/addresses', data)
    return response.data
  },
  update: async (id: number, data: Partial<Address>) => {
    const response = await api.put(`/addresses/${id}`, data)
    return response.data
  },
  delete: async (id: number) => {
    const response = await api.delete(`/addresses/${id}`)
    return response.data
  }
}

export const messageService = {
  getConversations: async () => {
    const response = await api.get('/messages/conversations')
    return response.data
  },
  getConversationMessages: async (id: number) => {
    const response = await api.get(`/messages/conversations/${id}/messages`)
    return response.data
  },
  sendMessage: async (receiverId: number, content: string) => {
    const response = await api.post('/messages/send', { receiverId, content })
    return response.data
  }
}

export const pagesService = {
  getBySlug: async (slug: string) => {
    const response = await api.get(`/pages/${slug}`)
    return response.data
  },
  getAll: async () => {
    const response = await api.get('/pages')
    return response.data
  }
}

export const settingsService = {
  get: async (group: string) => {
    const response = await api.get(`/settings/${group}`)
    return response.data
  },
  update: async (group: string, settings: any) => {
    const response = await api.put(`/settings/${group}`, settings)
    return response.data
  }
}

export const disputeService = {
  getDisputes: async () => {
    const response = await api.get('/disputes/me')
    return response.data
  },
  getSellerDisputes: async () => {
    const response = await api.get('/disputes/seller')
    return response.data
  },
  getDispute: async (id: number) => {
    const response = await api.get(`/disputes/${id}`)
    return response.data
  },
  createDispute: async (data: any) => {
    const response = await api.post('/disputes', data)
    return response.data
  },
  addMessage: async (id: number, content: string) => {
    const response = await api.post(`/disputes/${id}/messages`, { message: content })
    return response.data
  }
}

export const ambassadorService = {
  getStats: async () => {
    const response = await api.get('/ambassadors/stats')
    return response.data
  },
  apply: async () => {
    const response = await api.post('/ambassadors/apply')
    return response.data
  },
  getReferrals: async () => {
    const response = await api.get('/ambassadors/stats')
    return response.data?.referrals || []
  }
}

export const uploadService = {
  upload: async (files: File[]) => {
    const formData = new FormData()
    files.forEach(file => {
      formData.append('images', file)
    })
    const response = await api.post('/upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    })
    return response.data
  }
}

export const statsService = {
  track: async (data: { path: string; referrer: string; session_id?: string }) => {
    try {
      // Échec silencieux possible car c'est facultatif
      await api.post('/stats/track', data)
    } catch (e) {
      console.warn('Analytics track failed', e)
    }
  }
}

// Intercepteur pour ajouter le token JWT
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('customer_token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => {
    return Promise.reject(error)
  }
)

// Intercepteur pour gérer les erreurs
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const requestUrl = String(error.config?.url || '')
      const isAuthAction =
        requestUrl.includes('/auth/login') ||
        requestUrl.includes('/auth/verify-2fa') ||
        requestUrl.includes('/auth/register') ||
        requestUrl.includes('/auth/2fa/') ||
        requestUrl.includes('/auth/change-password') ||
        (requestUrl.includes('/auth/profile') && error.config?.method?.toLowerCase() === 'put')

      if (!isAuthAction) {
        localStorage.removeItem('customer_token')
        localStorage.removeItem('customer_data')

        const pathname = window.location.pathname
        if (!pathname.includes('/login') && !pathname.includes('/register')) {
          window.location.href = '/login'
        }
      }
      return Promise.reject(error)
    }
    return Promise.reject(error)
  }
)

export * from './products'
export * from './orders'
export * from './promotions'
export * from './payment'
export * from './vendor'

export default api
