import { beijingToday } from '../beijingDate';
import React, { useEffect, useMemo, useState } from 'react';
import { Drawer, message } from 'antd';
import {
  AppstoreOutlined, ScheduleOutlined, ProjectOutlined, BarChartOutlined,
  FormOutlined, CalendarOutlined, ProfileOutlined, DatabaseOutlined,
  LogoutOutlined, RightOutlined, CloseOutlined, SyncOutlined, MenuOutlined, SettingOutlined, UserOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from '../auth';
import { api } from '../api/client';
import { confirmNavigation } from '../utils/navigationGuard';

const PAGE_TITLES: Record<string, string> = {
  '/dashboard': '工作台',
  '/plans': '生产计划',
  '/planning': '编制计划',
  '/reports': '生产报表',
  '/worklogs': '报工记录',
  '/attendance': '考勤管理',
  '/orders': '工单管理',
  '/archives': '基础档案',
  '/admin': '系统管理',
  '/employee': '注塑报工',
};

type NavItem = { key: string; label: string; icon: React.ReactNode; roles?: string[] };

export default function MobileShell() {
  const { user, logout, hasRole } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [today, setToday] = useState(beijingToday());
  const [syncing, setSyncing] = useState(false);
  const [draftCount, setDraftCount] = useState(0);
  const [showBoot, setShowBoot] = useState(() => {
    try { return !sessionStorage.getItem('zhisu_m_boot'); } catch { return true; }
  });
  const [bootProgress, setBootProgress] = useState(0);
  const [bootReady, setBootReady] = useState(false);
  const [bootLeaving, setBootLeaving] = useState(false);

  useEffect(() => {
    api.get('/bootstrap').then((d: any) => d?.today && setToday(d.today)).catch(() => undefined);
  }, []);

  useEffect(() => {
    const onDraft = (e: Event) => setDraftCount(Number((e as CustomEvent).detail) || 0);
    window.addEventListener('zhisu:draft-count', onDraft);
    return () => window.removeEventListener('zhisu:draft-count', onDraft);
  }, []);

  useEffect(() => {
    if (!showBoot) return;
    const start = Date.now();
    const t = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - start) / 1700) * 100));
      setBootProgress(pct);
      if (pct >= 100) {
        setBootReady(true);
        window.clearInterval(t);
      }
    }, 60);
    return () => window.clearInterval(t);
  }, [showBoot]);

  const enterApp = () => {
    setBootLeaving(true);
    window.setTimeout(() => {
      try { sessionStorage.setItem('zhisu_m_boot', '1'); } catch { /* ignore */ }
      setShowBoot(false);
    }, 480);
  };

  const isEmployee = user?.role === 'EMPLOYEE';
  const isSupervisor = user?.role === 'SUPERVISOR';
  const isStat = user?.role === 'STAT';
  const isSales = user?.role === 'SALES';
  const homePath = isSupervisor ? '/plans' : isStat ? '/worklogs' : isSales ? '/reports' : '/dashboard';
  const allItems: NavItem[] = isSales
    ? [{ key: '/reports', label: '生产报表', icon: <BarChartOutlined /> }]
    : isEmployee
    ? [{ key: '/employee', label: '注塑报工', icon: <FormOutlined /> }]
    : [
    { key: '/dashboard', label: '工作台', icon: <AppstoreOutlined /> },
    { key: '/reports', label: '生产报表', icon: <BarChartOutlined /> },
    { key: '/worklogs', label: '报工记录', icon: <FormOutlined />, roles: ['STAT', 'ADMIN'] },
    { key: '/attendance', label: '考勤管理', icon: <CalendarOutlined />, roles: ['STAT', 'ADMIN'] },
    { key: '/orders', label: '工单管理', icon: <ProfileOutlined />, roles: ['STAT', 'ADMIN'] },
    { key: '/plans', label: '生产计划', icon: <ScheduleOutlined /> },
    { key: '/planning', label: '编制计划', icon: <ProjectOutlined />, roles: ['SUPERVISOR', 'ADMIN'] },
    { key: '/archives', label: '基础档案', icon: <DatabaseOutlined /> },
    { key: '/admin', label: '系统管理', icon: <SettingOutlined />, roles: ['ADMIN'] },
  ];
  const allowedItems = useMemo(
    () => allItems.filter((it) => {
      // 车间主管 / 车间统计移动端不再展示原“工作台”页面（原页面入口由“更多”改为工作台菜单）
      if ((isSupervisor || isStat) && it.key === '/dashboard') return false;
      return !it.roles || hasRole(...it.roles);
    }),
    [hasRole, isSupervisor, isStat, user?.role],
  );

  const tabs = useMemo(() => {
    if (isSales) {
      return [{ key: '/reports', label: '生产报表', icon: <BarChartOutlined /> }];
    }
    if (isEmployee) {
      return [
        { key: '/employee', label: '注塑报工', icon: <FormOutlined /> },
        { key: '__more', label: '我的', icon: <UserOutlined /> },
      ];
    }
    if (isSupervisor) {
      return [
        { key: '/plans', label: '生产计划', icon: <ScheduleOutlined /> },
        { key: '/planning', label: '编制计划', icon: <ProjectOutlined /> },
        { key: '/reports', label: '生产报表', icon: <BarChartOutlined /> },
        { key: '__more', label: '工作台', icon: <AppstoreOutlined /> },
      ];
    }
    if (isStat) {
      return [
        { key: '/worklogs', label: '报工记录', icon: <FormOutlined /> },
        { key: '/reports', label: '生产报表', icon: <BarChartOutlined /> },
        { key: '/orders', label: '工单管理', icon: <ProfileOutlined /> },
        { key: '__more', label: '工作台', icon: <AppstoreOutlined /> },
      ];
    }
    const has = (k: string) => allowedItems.some((it) => it.key === k);
    const result: { key: string; label: string; icon: React.ReactNode }[] = [
      { key: '/dashboard', label: '工作台', icon: <AppstoreOutlined /> },
      { key: '/reports', label: '生产报表', icon: <BarChartOutlined /> },
      { key: '/plans', label: '生产计划', icon: <ScheduleOutlined /> },
    ];
    if (has('/planning')) {
      result.push({ key: '/planning', label: '编制计划', icon: <ProjectOutlined /> });
    } else if (has('/attendance')) {
      result.push({ key: '/attendance', label: '考勤', icon: <CalendarOutlined /> });
    } else {
      result.push({ key: '/archives', label: '基础档案', icon: <DatabaseOutlined /> });
    }
    result.push({ key: '__more', label: '更多', icon: <MenuOutlined /> });
    return result.slice(0, 5);
  }, [allowedItems, hasRole, isEmployee, isSupervisor, isStat]);

  const title = PAGE_TITLES[location.pathname] || '生产计划';
  const activeKey = tabs.some((t) => t.key === location.pathname) ? location.pathname : '__more';
  const showSync = location.pathname === '/plans' || location.pathname === '/planning';

  const onTab = async (key: string) => {
    if (key === '__more') {
      setMoreOpen(true);
      return;
    }
    if (await confirmNavigation()) navigate(key);
  };

  const go = async (key: string) => {
    if (await confirmNavigation()) {
      setMoreOpen(false);
      navigate(key);
    }
  };

  const doSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      if (location.pathname === '/planning') {
        const res = await api.post<any>('/plan-work-orders/sync');
        message.success(`可用工单同步完成，共 ${res?.totalCount ?? 0} 条`);
      } else {
        const res = await api.post<any>('/kingdee/work-orders/sync', {}, { timeout: 300000 });
        message.success(res?.message || `工单同步完成，共 ${res?.totalCount ?? 0} 条`);
      }
      window.dispatchEvent(new CustomEvent('zhisu:refresh'));
    } catch {
      // 错误提示由请求拦截器处理
    } finally {
      setSyncing(false);
    }
  };

  if (showBoot) {
    return (
      <div className={`m-boot ${bootLeaving ? 'leave' : ''}`}>
        <div className={`m-boot-inner ${bootReady ? 'ready' : ''}`}>
          <div className="m-boot-frame" aria-hidden="true" />
          <div className="m-boot-content">
            <div className="m-boot-mark" aria-hidden="true">
              <svg viewBox="0 0 100 100" fill="none">
                <circle cx="50" cy="50" r="46" stroke="#a5aeff" strokeWidth="1.5" />
                <circle cx="50" cy="50" r="37" stroke="#c4b5fd" strokeWidth="1.1" opacity=".55" />
                <path d="M50 27 75 41v28L50 83 25 69V41Z" stroke="#6366f1" strokeWidth="1.7" />
                <path d="M25 41l25 14 25-14" stroke="#6366f1" strokeWidth="1.7" />
                <path d="M50 55v28" stroke="#7c5cff" strokeWidth="1.7" />
                <circle cx="50" cy="55" r="3.4" fill="#7c5cff" />
              </svg>
            </div>
            <div className="m-boot-kicker">智塑云 · 注塑车间数字化</div>
            <h1 className="m-boot-title">智塑云</h1>
            <div className="m-boot-divider"><i /><span>◆</span><i /></div>
            <div className="m-boot-sub">轻盈 · 清晰 · 协同</div>
            <div className="m-boot-slogan">让每一台机 · 每一张单 · 都清清楚楚</div>
            <div className="m-boot-load">
              <div className="m-boot-bar"><i style={{ width: `${bootProgress}%` }} /></div>
              <div className="m-boot-load-t">LOADING · {bootProgress}%</div>
            </div>
            <button type="button" className={`m-boot-enter ${bootReady ? 'show' : ''}`} disabled={!bootReady} onClick={enterApp}>
              进入系统
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="m-app">
      <header className="m-header">
        <div className="m-header-in">
          <div className="m-brand" onClick={async () => { if (await confirmNavigation()) navigate(homePath); }}>
            <span className="m-brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2.5 21 7v10l-9 4.5L3 17V7l9-4.5Z" />
                <path d="M3 7l9 4.5L21 7" />
                <path d="M12 11.5v10" />
              </svg>
            </span>
            <h1>注塑车间</h1>
            <span className="m-brand-sub">{title}</span>
          </div>
          <div className="m-head-right">
            {showSync && (
              <button type="button" className="m-top-btn" disabled={syncing} onClick={doSync}>
                <SyncOutlined spin={syncing} />
                <span>{syncing ? '同步中…' : '同步工单'}</span>
              </button>
            )}
            <span className="m-date-pill">{today.slice(5)}</span>
            <button className="m-avatar" type="button" onClick={() => setMoreOpen(true)} aria-label="打开更多菜单">
              {user?.displayName?.slice(0, 1) || '我'}
            </button>
          </div>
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
            <span className="m-tab-icon">
              {t.icon}
              {t.key === '/planning' && draftCount > 0 && (
                <i className="m-tab-badge">{draftCount}</i>
              )}
            </span>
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
        rootClassName="m-more-drawer"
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
            onClick={async () => {
              if (!(await confirmNavigation())) return;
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