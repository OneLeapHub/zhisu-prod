import React, { useState } from 'react';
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
  const [ticketError] = useState(() => {
    const fromSession = sessionStorage.getItem('ticketLoginError');
    sessionStorage.removeItem('ticketLoginError');
    const fromQuery = new URLSearchParams(window.location.search).get('ticketError');
    const fromQueryMsg = new URLSearchParams(window.location.search).get('ticketMessage');
    return fromSession || (fromQuery ? (fromQueryMsg || '登录票据无效、已使用或已过期，请从集成中心重新进入') : '');
  });
  const localMode = new URLSearchParams(window.location.search).get('local') === '1';
  const [autoTried, setAutoTried] = useState(() => {
    try { return sessionStorage.getItem('feishuAutoTried') === '1'; } catch { return false; }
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
    try {
      const info = await api.get<any>('/auth/feishu/authorize-url');
      if (info?.configured && info?.url) {
        try { sessionStorage.setItem('feishuAutoTried', '1'); } catch { /* ignore */ }
        message.loading('正在前往飞书授权登录…', 2);
        window.location.href = info.url;
      } else {
        message.info(info?.fallbackHint || '请前往集成中心，使用飞书账号授权登录后点击本应用卡片进入');
      }
    } finally {
      setFeishuLoading(false);
    }
  };

  // 打开系统未登录 → 自动跳转飞书授权登录（经集成中心发起；一次会话只自动跳一次，避免死循环）
  React.useEffect(() => {
    if (token || ticketError || localMode || autoTried) return;
    setAutoTried(true);
    try { sessionStorage.setItem('feishuAutoTried', '1'); } catch { /* ignore */ }
    feishuLogin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
          {ticketError && (
            <Alert type="error" showIcon message={ticketError} style={{ marginBottom: 12 }} />
          )}

          <Button
            block
            size="large"
            icon={<ThunderboltOutlined />}
            loading={feishuLoading}
            onClick={feishuLogin}
            style={{ marginBottom: 6, borderColor: '#cbd0ff', color: '#5b5ce6', background: '#f8f8ff' }}
          >
            飞书登录（通过集成中心）
          </Button>
          <div style={{ textAlign: 'center', marginBottom: 4 }}>
            <Button
              type="link"
              size="small"
              onClick={() => { window.location.href = '/login?local=1'; }}
              style={{ color: '#8b9aa5', fontSize: 12 }}
            >
              使用本地账号密码登录
            </Button>
          </div>
          <Divider plain style={{ fontSize: 12, color: '#8b9aa5', margin: '12px 0' }}>本地账号密码登录（兜底）</Divider>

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