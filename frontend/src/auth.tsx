import React, { createContext, useContext, useMemo, useState } from 'react';
import { TOKEN_KEY, USER_KEY, api } from './api/client';
import type { LoginResult, User } from './types';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  login: (result: LoginResult) => void;
  logout: () => void;
  hasRole: (...roles: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(readUser);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));

  const login = (result: LoginResult) => {
    localStorage.setItem(TOKEN_KEY, result.token);
    localStorage.setItem(USER_KEY, JSON.stringify(result.user));
    setToken(result.token);
    setUser(result.user);
  };

  const logout = () => {
    api.post('/auth/logout').catch(() => undefined);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    try { sessionStorage.removeItem('feishuAutoTried'); } catch { /* ignore */ }
    setToken(null);
    setUser(null);
  };

  const value = useMemo<AuthContextValue>(() => ({
    user,
    token,
    login,
    logout,
    hasRole: (...roles: string[]) => !!user && roles.includes(user.role),
  }), [user, token]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export const ROLE_LABEL: Record<string, string> = {
  SUPERVISOR: '车间主管',
  STAT: '车间统计',
  MANAGER: '管理员',
  ADMIN: '系统管理员',
  EMPLOYEE: '车间员工',
  VIEWER: '只读观察员',
  SALES: '销售',
};