import { apiClient } from './client';

export interface LoginParams {
  username: string;
  password: string;
  captcha: string;
}

export interface RegisterParams {
  username: string;
  password: string;
  captcha: string;
}

export interface AuthResponse {
  code: number;
  message: string;
  data?: { user_id: number; username: string };
}

export const authApi = {
  // 验证码图片地址 (带时间戳防缓存)
  getCaptchaUrl: () => `/auth/captcha?t=${Date.now()}`,

  // 登录
  login: async (params: LoginParams): Promise<AuthResponse> => {
    const res = await apiClient.post<AuthResponse>('/auth/login', params);
    return res.data;
  },

  // 注册
  register: async (params: RegisterParams): Promise<AuthResponse> => {
    const res = await apiClient.post<AuthResponse>('/auth/register', params);
    return res.data;
  },

  // 登出
  logout: async (): Promise<AuthResponse> => {
    const res = await apiClient.post<AuthResponse>('/auth/logout');
    return res.data;
  },

  // 获取当前登录状态
  getStatus: async (): Promise<AuthResponse> => {
    const res = await apiClient.get<AuthResponse>('/auth/status');
    return res.data;
  },

  // 获取个人资料
  getProfile: async (): Promise<AuthResponse> => {
    const res = await apiClient.get<AuthResponse>('/auth/profile');
    return res.data;
  },

  // 修改用户名
  updateProfile: async (username: string): Promise<AuthResponse> => {
    const res = await apiClient.put<AuthResponse>('/auth/profile', { new_username: username });
    return res.data;
  },

  // 修改密码
  changePassword: async (old_password: string, new_password: string, confirm_password: string): Promise<AuthResponse> => {
    const res = await apiClient.put<AuthResponse>('/auth/password', {
      old_password,
      new_password,
      confirm_password,
    });
    return res.data;
  },
};
