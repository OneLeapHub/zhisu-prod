import React, { useEffect, useMemo, useState } from 'react';
import { Drawer } from 'antd';
import {
  AppstoreOutlined, ScheduleOutlined, ProjectOutlined, BarChartOutlined,
  FormOutlined, CalendarOutlined, ProfileOutlined, DatabaseOutlined,
  LogoutOutlined, RightOutlined, CloseOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from '../auth';
import { api } from '../api/client';

const PAGE_TITLES: Record<string, string> = {
  '/dashboard': '工作台',
  '/plans': '生产计划',
  '/planning': '排产编制',
  '/reports': '生产报表',
  '/worklogs': '报工记录',
  '/attendance': '考勤管理',
  '/orders': '工单管理',
  '/archives': '基础档案',
};

type NavItem = { key: string; label: string; icon: React.ReactNode; roles?: string[] };

export default function MobileShell() {
  const { user, logout, hasRole } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [today, setToday] = useState('2026-12-22');

  useEffect(() => {
    api.get('/bootstrap').then((d: any) => d?.today && setToday(d.today)).catch(() => undefined);
  }, []);

  const allItems: NavItem[] = [
    { key: '/dashboard', label: '工作台', icon: <AppstoreOutlined /> },
    { key: '/plans', label: '生产计划', icon: <ScheduleOutlined /> },
    { key: '/planning', label: '排产编制', icon: <ProjectOutlined />, roles: ['SUPERVISOR', 'ADMIN'] },
    { key: '/reports', label: '生产报表', icon: <BarChartOutlined /> },
    { key: '/worklogs', label: '报工记录', icon: <FormOutlined />, roles: ['STAT', 'ADMIN'] },
    { key: '/attendance', label: '考勤管理', icon: <CalendarOutlined />, roles: ['STAT', 'ADMIN'] },
    { key: '/orders', label: '工单管理', icon: <ProfileOutlined />, roles: ['STAT', 'ADMIN'] },
    { key: '/archives', label: '基础档案', icon: <DatabaseOutlined /> },
  ];
  const allowedItems = useMemo(
    () => allItems.filter((it) => !it.roles || hasRole(...it.roles)),
    [hasRole],
  );

  const tabs = useMemo(() => {
    const has = (k: string) => allowedItems.some((it) => it.key === k);
    const result: { key: string; label: string; icon: React.ReactNode }[] = [
      { key: '/dashboard', label: '工作台', icon: <AppstoreOutlined /> },
      { key: '/plans', label: '计划', icon: <ScheduleOutlined /> },
    ];
    if (has('/planning')) result.push({ key: '/planning', label: '排产', icon: <ProjectOutlined /> });
    result.push({ key: '/reports', label: '报表', icon: <BarChartOutlined /> });
    if (!has('/planning')) {
      result.push(has('/attendance')
        ? { key: '/attendance', label: '考勤', icon: <CalendarOutlined /> }
        : { key: '/worklogs', label: '报工', icon: <FormOutlined /> });
    }
    result.push({ key: '__more', label: '更多', icon: <AppstoreOutlined /> });
    return result.slice(0, 5);
  }, [allowedItems, hasRole]);

  const title = PAGE_TITLES[location.pathname] || '智塑云';
  const activeKey = tabs.some((t) => t.key === location.pathname) ? location.pathname : '__more';

  const onTab = (key: string) => {
    if (key === '__more') {
      setMoreOpen(true);
      return;
    }
    navigate(key);
  };

  const go = (key: string) => {
    setMoreOpen(false);
    navigate(key);
  };

  return (
    <div className="m-app">
      <header className="m-header">
        <div className="m-brand" onClick={() => navigate('/dashboard')}>
          <div className="m-logo">塑</div>
          <div>
            <div className="m-brand-name">智塑云</div>
            <div className="m-brand-sub">{title}</div>
          </div>
        </div>
        <div className="m-head-right">
          <span className="m-date-pill">{today.slice(5)}</span>
          <button className="m-avatar" type="button" onClick={() => setMoreOpen(true)} aria-label="打开更多菜单">
            {user?.displayName?.slice(0, 1) || '我'}
          </button>
        </div>
      </header>

      <main className="m-main">
        <Outlet />
      </main>

      <nav className="m-tabbar" aria-label="底部导航">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`m-tab ${activeKey === t.key ? 'active' : ''}`}
            onClick={() => onTab(t.key)}
          >
            <span className="m-tab-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      <Drawer
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        placement="bottom"
        height="auto"
        closable={false}
        className="m-more-drawer"
        styles={{ body: { padding: 0 } }}
      >
        <div className="m-sheet">
          <div className="m-sheet-handle" />
          <div className="m-sheet-head">
            <div>
              <div className="m-sheet-title">你好，{user?.displayName}</div>
              <div className="m-sheet-sub">
                {ROLE_LABEL[user?.role || ''] || user?.role} · {user?.department || '注塑车间'}
              </div>
            </div>
            <button type="button" className="m-sheet-close" onClick={() => setMoreOpen(false)}>
              <CloseOutlined />
            </button>
          </div>
          <div className="m-more-grid">
            {allowedItems.map((it) => (
              <button
                key={it.key}
                type="button"
                className={`m-more-item ${location.pathname === it.key ? 'active' : ''}`}
                onClick={() => go(it.key)}
              >
                <span className="m-more-icon">{it.icon}</span>
                <span>{it.label}</span>
                <RightOutlined className="m-more-arrow" />
              </button>
            ))}
          </div>
          <button
            type="button"
            className="m-logout"
            onClick={() => {
              setMoreOpen(false);
              logout();
              navigate('/login');
            }}
          >
            <LogoutOutlined /> 退出登录
          </button>
        </div>
      </Drawer>
    </div>
  );
}