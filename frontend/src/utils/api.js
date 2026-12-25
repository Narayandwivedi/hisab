import axios from 'axios';

const api = axios.create({
  // In dev the Vite server passes /api on to the backend, so it works from a phone too
  baseURL: import.meta.env.DEV ? '/api' : (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5002/api'),
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.response.use(
  (response) => response.data,
  (error) => {
    if (error.response?.status === 401 && !['/login'].includes(window.location.pathname) && !error.config?.url?.includes('/users/')) {
      window.location.href = '/login';
    }
    // No reply, or the dev proxy's empty 500 when the backend is down
    const unreachable = !error.response || (error.response.status >= 500 && !error.response.data?.message);
    if (unreachable) return Promise.reject(new Error('Cannot reach the server. Make sure the backend and MongoDB are running.'));
    return Promise.reject(new Error(error.response.data?.message || error.message || 'Something went wrong'));
  }
);

export default api;
