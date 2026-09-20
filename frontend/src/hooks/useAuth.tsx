import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authApi } from '../api/auth';
import type { LoginParams, RegisterParams } from '../api/auth';
import type { User } from '../types';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (params: LoginParams) => Promise<void>;
  register: (params: RegisterParams) => Promise<void>;
  logout: () => Promise<void>;
  checkStatus: () => Promise<boolean>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const checkStatus = useCallback(async (): Promise<boolean> => {
    try {
      const res = await authApi.getStatus();
      if (res.code === 0 && res.data) {
        setUser({ id: res.data.user_id, username: res.data.username });
        return true;
      } else {
        setUser(null);
        return false;
      }
    } catch {
      setUser(null);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await authApi.getProfile();
      if (res.code === 0 && res.data) {
        setUser({ id: res.data.user_id, username: res.data.username });
      }
    } catch (e) { throw e; }
  }, []);

  const login = async (params: LoginParams) => {
    const res = await authApi.login(params);
    if (res.code === 0) {
      if (!await checkStatus()) throw new Error('会话确认失败，请重新登录');
    } else {
      throw new Error(res.message || '登录失败');
    }
  };

  const register = async (params: RegisterParams) => {
    const res = await authApi.register(params);
    if (res.code === 0) {
      if (!await checkStatus()) throw new Error('会话确认失败，请重新登录');
    } else {
      throw new Error(res.message || '注册失败');
    }
  };

  const logout = async () => {
    await authApi.logout();
    setUser(null);
  };

  useEffect(() => {
    checkStatus();

    const handleUnauthorized = () => {
      setUser(null);
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, [checkStatus]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        logout,
        checkStatus,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
