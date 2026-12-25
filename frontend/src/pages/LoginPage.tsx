import React, { useEffect, useRef, useState } from 'react';
import { Alert, Form, Input, Button, message, Divider, Space, Tag } from 'antd';
import { UserOutlined, LockOutlined, LoginOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { LoginResult } from '../types';
import { useIsMobile } from '../mobile/useIsMobile';

export default function LoginPage() {
  const { login, token, user } = useAuth();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [feishuLoading, setFeishuLoading] = useState(false);
  const [feishuError, setFeishuError] = useState('');
  const oauthHandled = useRef(false);
  const [ticketError] = useState(() => {
    const fromSession = sessionStorage.getItem('ticketLoginError');
    sessionStorage.removeItem('ticketLoginError');
    const fromQuery = new URLSearchParams(window.location.search).get('ticketError');
    const fromQueryMsg = new URLSearchParams(window.location.search).get('ticketMessage');
    return fromSession || (fromQuery ? (fromQueryMsg || '登录票据无效、已使用或已过期，请从集成中心重新进入') : '');
  });

  React.useEffect(() => {
    if (token) {
      const target = user?.role === 'EMPLOYEE' ? '/employee'
        : user?.role === 'STAT' ? (isMobile ? '/worklogs' : '/reports')
          : (isMobile ? '/plans' : '/dashboard');
      navigate(target, { replace: true });
    }
  }, [token, navigate, isMobile, user]);

  const afterLogin = (result: LoginResult) => {
    login(result);
    message.success(`欢迎回来，${result.user.displayName}`);
    const target = result.user.role === 'EMPLOYEE' ? '/employee'
      : result.user.role === 'STAT' ? (isMobile ? '/worklogs' : '/reports')
        : (isMobile ? '/plans' : '/dashboard');
    navigate(target, { replace: true });
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('feishuError');
    if (err) {
      setFeishuError(err);
      window.history.replaceState({}, '', '/login');
      return;
    }
    const code = params.get('code');
    const state = params.get('state');
    if (!code || !state || oauthHandled.current) return;
    oauthHandled.current = true;
    setFeishuLoading(true);
    setFeishuError('');
    api.post<LoginResult>('/auth/feishu/callback', { code, state })
      .then((result) => {
        window.history.replaceState({}, '', '/login');
        afterLogin(result);
      })
      .catch((e: any) => {
        setFeishuError(e?.response?.data?.message || e?.message || '飞书授权登录失败，请重试');
        window.history.replaceState({}, '', '/login');
      })
      .finally(() => setFeishuLoading(false));
  }, []);

  const onFinish = async (values: { username: string; password: string }) => {
    setLoading(true);
    try {
      const result = await api.post<LoginResult>('/auth/login', values);
      afterLogin(result);
    } finally {
      setLoading(false);
    }
  };

  const feishuLogin = async () => {
    setFeishuLoading(true);
    setFeishuError('');
    try {
      const info = await api.get<any>('/auth/feishu/authorize-url', {
        params: { origin: window.location.origin },
      });
      if (info?.configured && info?.url) {
        window.location.href = info.url;
      } else {
        const msg = info?.fallbackHint || '请管理员先在「系统管理 → 飞书集成」配置飞书应用 App ID 和 App Secret';
        setFeishuError(msg);
        message.warning(msg);
      }
    } catch (e: any) {
      setFeishuError(e?.response?.data?.message || e?.message || '获取飞书授权地址失败');
    } finally {
      setFeishuLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-hero">
        <div>
          <div className="login-brand">ZHISU CLOUD · 智塑云</div>
          <div className="login-title">注塑车间<br />生产管理系统</div>
          <div className="login-desc">
            面向注塑车间的计划排产、生产报表、计件考勤与工单协同平台。
            生产计划、统计报表与考勤工时一体化流转，数据实时落库。
          </div>
          <div className="login-features">
            <div className="login-feature">计划排产 · 数量变更留痕</div>
            <div className="login-feature">生产报表 · 自动联动计划</div>
            <div className="login-feature">考勤工时 · 异常自动识别</div>
            <div className="login-feature">工单协同 · 全流程状态锁定</div>
          </div>
        </div>
        <div style={{ fontSize: 12, opacity: .58, position: 'relative', zIndex: 1 }}>
          智塑云 v1.0.0 · React + TypeScript + Ant Design · Spring Boot 3 + MySQL
        </div>
      </div>

      <div className="login-form-side">
        <div className="login-card">
          <h2>登录系统</h2>
          <div className="hint">使用飞书账号或本地账号登录注塑车间生产管理系统</div>
          {(ticketError || feishuError) && (
            <Alert type="error" showIcon message={ticketError || feishuError} style={{ marginBottom: 12 }} />
          )}

          <Button
            block
            size="large"
            icon={<ThunderboltOutlined />}
            loading={feishuLoading}
            onClick={feishuLogin}
            style={{ marginBottom: 6, borderColor: '#cbd0ff', color: '#5b5ce6', background: '#f8f8ff' }}
          >
            飞书账号授权登录
          </Button>
          <div style={{ fontSize: 12, color: '#8b9aa5', textAlign: 'center', marginBottom: 4 }}>
            跳转飞书官方授权页，扫码或点击确认登录
          </div>
          <Divider plain style={{ fontSize: 12, color: '#8b9aa5', margin: '16px 0' }}>本地账号密码登录（兜底）</Divider>

          <Form form={form} layout="vertical" onFinish={onFinish} initialValues={{ username: 'zhangwei', password: '123456' }}>
            <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
              <Input size="large" prefix={<UserOutlined />} placeholder="请输入用户名" autoComplete="username" />
            </Form.Item>
            <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password size="large" prefix={<LockOutlined />} placeholder="请输入密码" autoComplete="current-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" block size="large" icon={<LoginOutlined />} loading={loading}>
              登录
            </Button>
          </Form>

          <div className="demo-accounts">
            <div style={{ fontWeight: 600, marginBottom: 4 }}>演示账号（密码均为 123456）</div>
            <Space wrap size={6}>
              <Button size="small" onClick={() => form.setFieldsValue({ username: 'zhangwei', password: '123456' })}>
                张伟 <Tag color="blue" style={{ marginInlineStart: 4 }}>车间主管</Tag>
              </Button>
              <Button size="small" onClick={() => form.setFieldsValue({ username: 'liumeiling', password: '123456' })}>
                刘美玲 <Tag color="green" style={{ marginInlineStart: 4 }}>车间统计</Tag>
              </Button>
              <Button size="small" onClick={() => form.setFieldsValue({ username: 'chenqi', password: '123456' })}>
                陈启 <Tag color="purple" style={{ marginInlineStart: 4 }}>车间员工</Tag>
              </Button>
            </Space>
          </div>
        </div>
      </div>
    </div>
  );
}