import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
});

// Retry on network errors and 5xx responses (up to 3 attempts, exponential backoff)
api.interceptors.response.use(
  undefined,
  async (error) => {
    const config = error.config;
    if (!config) return Promise.reject(error);

    config._retryCount = (config._retryCount || 0) + 1;

    const isNetworkError = !error.response;
    const isServerError = error.response?.status >= 500;

    if (config._retryCount <= 3 && (isNetworkError || isServerError)) {
      const delay = 500 * 2 ** (config._retryCount - 1); // 500ms, 1s, 2s
      await new Promise(r => setTimeout(r, delay));
      return api(config);
    }

    return Promise.reject(error);
  }
);

export default api;
