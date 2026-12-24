import React, { useEffect, useState } from 'react';
import { Layout, Menu, Dropdown, Avatar, Tag, Space, Button, Grid } from 'antd';
import {
  DashboardOutlined, ScheduleOutlined, ProjectOutlined, BarChartOutlined,
  FormOutlined, CalendarOutlined, ProfileOutlined, DatabaseOutlined,
  LogoutOutlined, MenuFoldOutlined, MenuUnfoldOutlined, UserOutlined,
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
  const [today, setToday] = useState('2026-12-22');
  const [openKeys, setOpenKeys] = useState<string[]>(['report-group']);

  useEffect(() => {
    api.get('/bootstrap').then((d: any) => d?.today && setToday(d.today)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (screens.lg === false) setCollapsed(true);
  }, [screens.lg]);

  useEffect(() => {
    if (location.pathname === '/reports' || location.pathname === '/worklogs') {
      setOpenKeys((keys) => (keys.includes('report-group') ? keys : [...keys, 'report-group']));
    }
  }, [location.pathname]);

  const canStat = hasRole('STAT', 'ADMIN');
  const menuItems: any[] = [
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
          ],
        }
      : { key: '/reports', icon: <BarChartOutlined />, label: '生产报表' },
    ...(canStat ? [
      { key: '/attendance', icon: <CalendarOutlined />, label: '考勤管理' },
      { key: '/orders', icon: <ProfileOutlined />, label: '工单管理' },
    ] : []),
    { key: '/plans', icon: <ScheduleOutlined />, label: '生产计划' },
    ...(hasRole('SUPERVISOR', 'ADMIN') ? [
      { key: '/planning', icon: <ProjectOutlined />, label: '排产编制' },
    ] : []),
    { key: '/archives', icon: <DatabaseOutlined />, label: '基础档案' },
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
        width={220}
        onBreakpoint={(broken) => setCollapsed(broken)}
        style={{ position: 'sticky', top: 0, height: '100vh', zIndex: 20 }}
      >
        <div style={{ height: 64, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px', color: '#fff', borderBottom: '1px solid rgba(255,255,255,.09)' }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, background: 'linear-gradient(135deg,#2c9bc4,#14866d)', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 15 }}>塑</div>
          {!collapsed && (
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, lineHeight: '20px', letterSpacing: 1.2 }}>智塑云</div>
              <div style={{ fontSize: 11.5, opacity: .72, letterSpacing: .4, marginTop: 1 }}>注塑车间生产管理</div>
            </div>
          )}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={selectedKeys}
          openKeys={openKeys}
          onOpenChange={(keys) => setOpenKeys(keys as string[])}
          items={menuItems}
          onClick={async ({ key }) => {
            if (key === location.pathname) return;
            if (await confirmNavigation()) navigate(key);
          }}
          style={{ borderInlineEnd: 0, marginTop: 10 }}
        />
        <div style={{ position: 'absolute', bottom: 12, left: 0, right: 0, textAlign: 'center', color: 'rgba(255,255,255,.38)', fontSize: 11 }}>
          {collapsed ? 'v1.0.0' : '智塑云 v1.0.0'}
        </div>
      </Sider>
      <Layout>
        <Header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #dbe4ea', position: 'sticky', top: 0, zIndex: 15 }}>
          <Space size={10}>
            <Button
              type="text"
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setCollapsed(!collapsed)}
            />
            <span style={{ fontWeight: 600, color: '#17384d', fontSize: 15.5 }}>注塑车间生产管理系统</span>
            <Tag color="blue" style={{ marginInlineStart: 4 }}>业务日期 {today}</Tag>
          </Space>
          <Space size={12}>
            <span style={{ color: '#647987', fontSize: 13 }} className="hide-mobile">{user?.department}</span>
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
                <Avatar size={30} style={{ background: '#0f5c8c' }} icon={<UserOutlined />} />
                <span style={{ fontWeight: 600, fontSize: 14 }}>{user?.displayName}</span>
                <Tag color={user?.role === 'STAT' ? 'green' : user?.role === 'ADMIN' ? 'purple' : 'blue'} style={{ marginInlineEnd: 0 }}>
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