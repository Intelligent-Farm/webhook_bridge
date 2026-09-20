import axios from 'axios';

export const apiClient = axios.create({
  baseURL: '', // 相对路径，开发由 Vite proxy 处理，生产由同源/Nginx 处理
  withCredentials: true, // 携带 Flask Cookie Session
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

// 统一错误处理与 401 拦截
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // 未登录且非登录/注册相关接口时，触发事件或跳转
      const path = window.location.pathname;
      if (!path.includes('/login') && !path.includes('/register')) {
        window.dispatchEvent(new CustomEvent('auth:unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);
