import { beijingToday } from '../beijingDate';
import React, { useEffect, useState } from 'react';
import { Layout, Menu, Dropdown, Avatar, Tag, Space, Button, Grid } from 'antd';
import {
  DashboardOutlined, ScheduleOutlined, ProjectOutlined, BarChartOutlined,
  FormOutlined, CalendarOutlined, ProfileOutlined, DatabaseOutlined,
  SettingOutlined, LogoutOutlined, MenuFoldOutlined, MenuUnfoldOutlined, UserOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from '../auth';
import { api } from '../api/client';
import { useIsMobile } from '../mobile/useIsMobile';
import MobileShell from '../mobile/MobileShell';
import { confirmNavigation } from '../utils/navigationGuard';

const { Header, Sider, Content } = Layout;
const { useBreakpoint } = Grid;

export default function AppLayout() {
  const isMobile = useIsMobile();
  if (isMobile) return <MobileShell />;
  return <DesktopLayout />;
}

function DesktopLayout() {
  const { user, logout, hasRole } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const screens = useBreakpoint();
  const [collapsed, setCollapsed] = useState(false);
  const [today, setToday] = useState(beijingToday());
  const [openKeys, setOpenKeys] = useState<string[]>(['report-group']);

  useEffect(() => {
    api.get('/bootstrap').then((d: any) => d?.today && setToday(d.today)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (screens.lg === false) setCollapsed(true);
  }, [screens.lg]);

  useEffect(() => {
    if (location.pathname === '/reports' || location.pathname === '/worklogs' || (location.pathname === '/injection-reports' && hasRole('STAT'))) {
      setOpenKeys((keys) => (keys.includes('report-group') ? keys : [...keys, 'report-group']));
    }
  }, [location.pathname]);

  const canStat = hasRole('STAT', 'ADMIN');
  const isEmployee = hasRole('EMPLOYEE');
  const isManager = hasRole('MANAGER');
  const isViewer = hasRole('VIEWER');
  const isSales = hasRole('SALES');
  const menuItems: any[] = isSales ? [
    { key: '/reports', icon: <BarChartOutlined />, label: '生产报表' },
  ] : isEmployee ? [
    { key: '/employee', icon: <FormOutlined />, label: '注塑报工' },
  ] : isManager ? [
    { key: '/injection-reports', icon: <FileTextOutlined />, label: '注塑报工管理' },
  ] : isViewer ? [
    { key: '/injection-reports', icon: <FileTextOutlined />, label: '注塑车间工作明细' },
  ] : [
    { key: '/dashboard', icon: <DashboardOutlined />, label: '工作台' },
    canStat
      ? {
          key: 'report-group',
          icon: <BarChartOutlined />,
          label: '生产报表',
          onTitleClick: async () => {
            if (location.pathname === '/reports') return;
            if (await confirmNavigation()) navigate('/reports');
          },
          children: [
            { key: '/worklogs', icon: <FormOutlined />, label: '报工记录' },
            ...(hasRole('STAT') ? [
              { key: '/injection-reports', icon: <FileTextOutlined />, label: '注塑车间工作明细' },
            ] : []),
          ],
        }
      : { key: '/reports', icon: <BarChartOutlined />, label: '生产报表' },
    ...(canStat ? [
      { key: '/attendance', icon: <CalendarOutlined />, label: '考勤管理' },
      { key: '/orders', icon: <ProfileOutlined />, label: '工单管理' },
    ] : []),
    ...(hasRole('ADMIN') ? [
      { key: '/injection-reports', icon: <FileTextOutlined />, label: '注塑报工管理' },
    ] : []),
    { key: '/plans', icon: <ScheduleOutlined />, label: '生产计划' },
    ...(hasRole('SUPERVISOR', 'ADMIN') ? [
      { key: '/planning', icon: <ProjectOutlined />, label: '排产编制' },
    ] : []),
    { key: '/archives', icon: <DatabaseOutlined />, label: '基础档案' },
    ...(hasRole('ADMIN') ? [
      { type: 'divider' as const },
      { key: '/admin', icon: <SettingOutlined />, label: '系统管理' },
    ] : []),
  ];
  const selectedKeys = location.pathname === '/reports'
    ? ['report-group']
    : [location.pathname];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        collapsible
        collapsed={collapsed}
        trigger={null}
        breakpoint="lg"
        collapsedWidth={0}
        width={232}
        onBreakpoint={(broken) => setCollapsed(broken)}
        style={{ position: 'sticky', top: 0, height: '100vh', zIndex: 20, background: '#fbfcff', borderRight: '1px solid #edf0f7' }}
      >
        <div style={{ height: 68, display: 'flex', alignItems: 'center', gap: 11, padding: '0 20px', color: '#1c2842', borderBottom: '1px solid #edf0f7' }}>
          <div style={{ width: 36, height: 36, borderRadius: 11, background: 'linear-gradient(135deg,#5b6cff,#9b5cff)', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 16, color: '#fff', boxShadow: '0 6px 14px rgba(99,102,241,.26)' }}>塑</div>
          {!collapsed && (
            <div>
              <div style={{ fontSize: 17, fontWeight: 800, lineHeight: '21px', letterSpacing: .3 }}>智塑云</div>
              <div style={{ fontSize: 11.5, color: '#8d97ae', letterSpacing: .2, marginTop: 1 }}>注塑车间生产管理</div>
            </div>
          )}
        </div>
        <Menu
          theme="light"
          mode="inline"
          selectedKeys={selectedKeys}
          openKeys={openKeys}
          onOpenChange={(keys) => setOpenKeys(keys as string[])}
          items={menuItems}
          onClick={async ({ key }) => {
            if (key === location.pathname) return;
            if (await confirmNavigation()) navigate(key);
          }}
          style={{ borderInlineEnd: 0, marginTop: 12, padding: '0 10px', background: 'transparent' }}
        />
        <div style={{ position: 'absolute', bottom: 14, left: 0, right: 0, textAlign: 'center', color: '#a5aec1', fontSize: 11 }}>
          {collapsed ? 'v1.0.0' : '智塑云 v1.0.0'}
        </div>
      </Sider>
      <Layout>
        <Header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #edf0f7', position: 'sticky', top: 0, zIndex: 15, background: 'rgba(255,255,255,.80)', backdropFilter: 'blur(18px)', height: 68, lineHeight: '68px' }}>
          <Space size={10}>
            <Button
              type="text"
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setCollapsed(!collapsed)}
              style={{ color: '#65718a' }}
            />
            <span style={{ fontWeight: 700, color: '#1d2842', fontSize: 16 }}>注塑车间生产管理系统</span>
            <Tag style={{ marginInlineStart: 4, background: '#f0f2ff', color: '#5a5ee8', border: 'none', borderRadius: 999, paddingInline: 10 }}>业务日期 {today}</Tag>
          </Space>
          <Space size={12}>
            <span style={{ color: '#8590a6', fontSize: 13 }} className="hide-mobile">{user?.department}</span>
            <Dropdown
              menu={{
                items: [
                  { key: 'role', label: `角色：${ROLE_LABEL[user?.role || ''] || user?.role}`, disabled: true },
                  { type: 'divider' },
                  { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: async () => { if (await confirmNavigation()) { logout(); navigate('/login'); } } },
                ],
              }}
            >
              <Space style={{ cursor: 'pointer' }}>
                <Avatar size={32} style={{ background: 'linear-gradient(135deg,#5b6cff,#9b5cff)', boxShadow: '0 4px 10px rgba(99,102,241,.22)' }} icon={<UserOutlined />} />
                <span style={{ fontWeight: 600, fontSize: 14, color: '#26324c' }}>{user?.displayName}</span>
                <Tag style={{ marginInlineEnd: 0, borderRadius: 999, border: 'none', background: user?.role === 'STAT' ? '#e9f8f1' : user?.role === 'ADMIN' ? '#f1ebff' : '#eef1ff', color: user?.role === 'STAT' ? '#168064' : user?.role === 'ADMIN' ? '#7b4ce0' : '#5563e8' }}>
                  {ROLE_LABEL[user?.role || ''] || user?.role}
                </Tag>
              </Space>
            </Dropdown>
          </Space>
        </Header>
        <Content>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}