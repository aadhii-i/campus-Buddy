import axios from 'axios'
import toast from 'react-hot-toast'

// Normalize the configured API URL so a dashboard value that's missing the
// trailing "/api" segment (e.g. "https://backend.onrender.com" instead of
// "https://backend.onrender.com/api") doesn't silently 404 every request.
const resolveBaseURL = () => {
  const raw = (import.meta.env.VITE_API_URL || 'http://localhost:3001/api').replace(/\/+$/, '')
  return raw.endsWith('/api') ? raw : `${raw}/api`
}

// Create axios instance with production-ready configuration
const api = axios.create({
  baseURL: resolveBaseURL(),
  timeout: 15000, // Increased timeout for production
  headers: {
    'Content-Type': 'application/json'
  },
  withCredentials: true // Enable cookies for session management
})

// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => {
    return Promise.reject(error)
  }
)

// Enhanced response interceptor with retry logic
api.interceptors.response.use(
  (response) => {
    return response
  },
  async (error) => {
    const originalRequest = error.config
    const message = error.response?.data?.message || error.message || 'An error occurred'

    // Auth endpoints (login / register / Google / password reset) own their
    // own error messaging via authService. A 400/401/403 here means "bad
    // credentials" or "validation failed" on a form the user is looking at —
    // NOT an expired session, so it must never trigger the logout+redirect
    // below. Let the error propagate untouched to the calling component.
    const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/google', '/auth/forgot-password', '/auth/reset-password']
    const isAuthRequest = AUTH_ENDPOINTS.some((path) => originalRequest?.url?.includes(path))

    // Resume Analyzer / Resume Chat calls are long-running (PDF parse + Gemini)
    // and carry their own generous per-request timeout. They must NOT be
    // silently replayed on a network error / timeout: a retry doubles an
    // already-long wait and can double-trigger a heavy AI call. Let the error
    // go straight to the call site, which shows one specific message.
    const isResumeRequest = originalRequest?.url?.includes('/resume/')

    // Handle network errors with retry (skip the retry for auth submits — a
    // login should not be silently replayed — and for resume calls, see above).
    if (!error.response && !originalRequest._retry && !originalRequest.noNetworkRetry && !isAuthRequest && !isResumeRequest) {
      originalRequest._retry = true
      try {
        return await api.request(originalRequest)
      } catch (retryError) {
        if (!originalRequest.silent) {
          toast.error('Network error. Please check your connection.')
        }
        return Promise.reject(retryError)
      }
    }

    if (isAuthRequest) {
      return Promise.reject(error)
    }

    // Resume Analyzer / Resume Chat calls (marked `silent`) own ALL of their
    // error messaging at the call site so the user sees exactly one clear
    // message. The one exception is a 401 — handled just below, the same way
    // as every other endpoint: the stored session is dead and must be cleared.
    const isResumeApi = originalRequest?.url?.includes('/resume/')
    if (isResumeApi && error.response && error.response.status !== 401) {
      return Promise.reject(error)
    }

    // Handle different status codes
    if (error.response?.status === 401) {
      // A 401 from any protected endpoint (Resume Analyzer included) means the
      // stored token is no longer valid — expired, or revoked server-side.
      // Clear it so the app's auth state (navbar, ProtectedRoute, anything
      // reading useAuth()) matches the backend's verdict instead of staying on
      // a stale "logged in" state, then send the user to log in again.
      // Event creation is the one exception: it has a local/offline fallback
      // and must not boot the user out of the page.
      const isEventCreate = originalRequest?.url?.includes('/events') && originalRequest?.method === 'post';
      if (isEventCreate) {
        toast.error('Not authorized to create event. Using local fallback.')
      } else {
        localStorage.removeItem('token')
        localStorage.removeItem('refreshToken')
        localStorage.removeItem('user')
        window.location.href = '/'
        toast.error('Session expired. Please log in again.')
      }
    } else if (error.response?.status === 403) {
      toast.error('Access denied.')
    } else if (error.response?.status === 404) {
      toast.error('Resource not found.')
    } else if (error.response?.status === 429) {
      toast.error('Too many requests. Please wait a moment.')
    } else if (error.response?.status >= 500) {
      // `silent` callers (e.g. the Resume Analyzer) render their own single,
      // specific message instead of this generic one — avoids stacking two or
      // three toasts for the same failure.
      if (!originalRequest.silent) {
        toast.error('Server error. Please try again later.')
      }
    } else if (error.code === 'ECONNABORTED') {
      if (!originalRequest.silent) {
        toast.error('Request timeout. Please try again.')
      }
    } else {
      // Only show toast for non-silent errors
      if (!originalRequest.silent) {
        toast.error(message)
      }
    }
    
    return Promise.reject(error)
  }
)

// API methods
export const apiService = {
  // Generic methods
  get: (url, config = {}) => api.get(url, config),
  post: (url, data, config = {}) => api.post(url, data, config),
  put: (url, data, config = {}) => api.put(url, data, config),
  patch: (url, data, config = {}) => api.patch(url, data, config),
  delete: (url, config = {}) => api.delete(url, config),

  // File upload
  uploadFile: (url, formData, onUploadProgress) => {
    return api.post(url, formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      },
      onUploadProgress: onUploadProgress
    })
  },

  // Health check
  healthCheck: () => api.get('/health'),

  // Auth endpoints
  auth: {
    login: (credentials) => api.post('/auth/login', credentials),
    register: (userData) => api.post('/auth/register', userData),
    googleLogin: (idToken) => api.post('/auth/google', { idToken }),
    logout: () => api.post('/auth/logout'),
    getCurrentUser: () => api.get('/auth/me'),
    refreshToken: () => api.post('/auth/refresh'),
    forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
    resetPassword: (token, password) => api.put(`/auth/reset-password/${token}`, { password })
  },

  // Events endpoints
  events: {
    getAll: (params = {}) => api.get('/events', { params }),
    getById: (id) => api.get(`/events/${id}`),
    create: (eventData) => api.post('/events', eventData),
    update: (id, eventData) => api.put(`/events/${id}`, eventData),
    delete: (id) => api.delete(`/events/${id}`),
    register: (id) => api.post(`/events/${id}/register`),
    unregister: (id) => api.delete(`/events/${id}/register`),
    getRegistrations: (id) => api.get(`/events/${id}/registrations`)
  },

  // Lost & Found endpoints
  lostFound: {
    getAll: (params = {}) => api.get('/lost-found', { params }),
    getById: (id) => api.get(`/lost-found/${id}`),
    create: (itemData) => api.post('/lost-found', itemData),
    update: (id, itemData) => api.put(`/lost-found/${id}`, itemData),
    delete: (id) => api.delete(`/lost-found/${id}`),
    markAsFound: (id) => api.patch(`/lost-found/${id}/found`),
    addComment: (id, comment) => api.post(`/lost-found/${id}/comments`, { comment })
  },

  // Community endpoints
  community: {
    getPosts: (params = {}) => api.get('/community', { params }),
    getPostById: (id) => api.get(`/community/${id}`),
    createPost: (postData) => api.post('/community', postData),
    updatePost: (id, postData) => api.put(`/community/${id}`, postData),
    deletePost: (id) => api.delete(`/community/${id}`),
    likePost: (id) => api.post(`/community/${id}/like`),
    unlikePost: (id) => api.delete(`/community/${id}/like`),
    addComment: (id, comment) => api.post(`/community/${id}/comments`, { comment }),
    deleteComment: (postId, commentId) => api.delete(`/community/${postId}/comments/${commentId}`)
  },

  // Placement endpoints
  placement: {
    getNews: (params = {}) => api.get('/placement', { params }),
    getNewsById: (id) => api.get(`/placement/${id}`),
    createNews: (newsData) => api.post('/placement', newsData, { noNetworkRetry: true, silent: true }),
    updateNews: (id, newsData) => api.put(`/placement/${id}`, newsData),
    deleteNews: (id) => api.delete(`/placement/${id}`),
    getStats: () => api.get('/placement/stats')
  },

  // Clubs endpoints
  clubs: {
    getAll: (params = {}) => api.get('/clubs', { params }),
    getBySlug: (slug) => api.get(`/clubs/${slug}`),
    create: (clubData) => api.post('/clubs', clubData),
    update: (id, clubData) => api.put(`/clubs/${id}`, clubData),
    delete: (id) => api.delete(`/clubs/${id}`),
    join: (id) => api.post(`/clubs/${id}/join`),
    registerRecruitment: (id) => api.post(`/clubs/${id}/register-recruitment`)
  },

  // Resume endpoints
  // `silent: true` — the Resume Analyzer / Resume Chat show ONE specific error
  // (from the response body) at the call site, so the global interceptor must
  // not also fire a generic "Server error" / "Network error" toast.
  // The instance-wide `timeout: 15000` is fine for normal CRUD but far too
  // short for the AI flow: an analysis is a full-resume Gemini call behind a
  // possibly cold-started Render dyno and legitimately takes 20-60s+. Each of
  // these overrides the timeout so the browser waits for Express's real
  // answer (Express itself caps the AI hop at AI_SERVICE_TIMEOUT_MS=120s)
  // instead of aborting early and showing a misleading "cannot reach server".
  resume: {
    // Runs the real, role-aware AI analysis against a resume already
    // saved via chatUpload() (sessionId links the two calls together)
    analyze: (sessionId, targetRole) =>
      api.post('/resume/analyze', { sessionId, targetRole }, { silent: true, timeout: 150000 }),
    getAnalysis: (id) => api.get(`/resume/analysis/${id}`),
    getRecommendations: (id) => api.get(`/resume/recommendations/${id}`),
    getUserAnalyses: () => api.get('/resume/user-analyses'),
    aiHealth: () => api.get('/resume/ai-health', { silent: true, timeout: 30000 }),
    geminiHealth: () => api.get('/resume/gemini-health', { silent: true, timeout: 60000 }),

    // Save + (optionally) index the uploaded resume.
    //   index=false (Resume Analyzer): just save the PDF so /analyze can parse
    //     it — cheap, reliable on a small dyno.
    //   index=true  (chat-first callers): also build the FAISS chat index now.
    chatUpload: (resumeFile, sessionId, { index = true } = {}) => {
      const formData = new FormData()
      formData.append('resume', resumeFile)
      if (sessionId) formData.append('sessionId', sessionId)
      formData.append('index', String(index))
      return api.post('/resume/chat/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        silent: true,
        timeout: index ? 120000 : 60000
      })
    },
    chatAsk: (sessionId, question) =>
      api.post('/resume/chat', { sessionId, question }, { silent: true, timeout: 120000 })
  }
}

export default api