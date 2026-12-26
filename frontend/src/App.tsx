import React, { useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Result, Button, Spin } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './auth';
import { TOKEN_KEY, USER_KEY, api } from './api/client';
import type { LoginResult } from './types';
import AppLayout from './layout/AppLayout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import PlansPage from './pages/PlansPage';
import PlanningPage from './pages/PlanningPage';
import ReportsPage from './pages/ReportsPage';
import WorkLogsPage from './pages/WorkLogsPage';
import AttendancePage from './pages/AttendancePage';
import OrdersPage from './pages/OrdersPage';
import InjectionWorksPage from './pages/InjectionWorksPage';
import ArchivesPage from './pages/ArchivesPage';
import AdminPage from './pages/AdminPage';
import { useIsMobile } from './mobile/useIsMobile';
import MobileDashboard from './mobile/MobileDashboard';
import MobilePlans from './mobile/MobilePlans';
import MobilePlanning from './mobile/MobilePlanning';
import MobileReports from './mobile/MobileReports';
import MobileWorkLogs from './mobile/MobileWorkLogs';
import MobileAttendance from './mobile/MobileAttendance';
import MobileOrders from './mobile/MobileOrders';
import MobileArchives from './mobile/MobileArchives';
import MobileAdmin from './mobile/MobileAdmin';
import MobileEmployee from './mobile/MobileEmployee';
import './theme-modern.css';

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { token } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  return children;
}

function RoleGuard({ roles, children }: { roles: string[]; children: React.ReactElement }) {
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  if (!hasRole(...roles)) {
    return (
      <Result
        status="403"
        title="无权限访问"
        subTitle="当前角色无法访问该页面"
        extra={<Button type="primary" onClick={() => navigate('/dashboard')}>返回工作台</Button>}
      />
    );
  }
  return children;
}

function DashboardRoute() {
  const { hasRole } = useAuth();
  const isMobile = useIsMobile();
  if (isMobile && hasRole('SUPERVISOR')) return <Navigate to="/plans" replace />;
  if (isMobile && hasRole('STAT')) return <Navigate to="/worklogs" replace />;
  if (hasRole('SALES')) return <Navigate to="/reports" replace />;
  if (hasRole('MANAGER', 'VIEWER')) return <Navigate to="/injection-reports" replace />;
  if (hasRole('EMPLOYEE')) return <MobileEmployee />;
  return isMobile ? <MobileDashboard /> : <DashboardPage />;
}

function HomeRedirect() {
  const { hasRole } = useAuth();
  const isMobile = useIsMobile();
  if (isMobile && hasRole('SUPERVISOR')) return <Navigate to="/plans" replace />;
  if (isMobile && hasRole('STAT')) return <Navigate to="/worklogs" replace />;
  if (hasRole('SALES')) return <Navigate to="/reports" replace />;
  if (hasRole('MANAGER', 'VIEWER')) return <Navigate to="/injection-reports" replace />;
  if (hasRole('EMPLOYEE')) return <Navigate to="/employee" replace />;
  return <Navigate to="/dashboard" replace />;
}

/**
 * P4 拒绝页：无效签名 / 已兑换 / 已过期的票据一律拒登，不建立本地会话。
 */
function TicketRejectedPage() {
  const navigate = useNavigate();
  const [reason] = useState(() => {
    const saved = sessionStorage.getItem('ticketRejectedReason');
    sessionStorage.removeItem('ticketRejectedReason');
    return saved || '登录票据无效、已使用或已过期';
  });
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f6f8fc' }}>
      <Result
        status="error"
        title="集成中心登录被拒绝"
        subTitle={`${reason}。请返回集成中心重新发起进入。`}
        extra={<Button type="primary" onClick={() => navigate('/login', { replace: true })}>返回登录页</Button>}
      />
    </div>
  );
}

/**
 * 集成中心入口 /#ticket=...：只把票据交给后端验签 + redeem，成功后建立本地会话；
 * 400 签名无效 / 409 已兑换 / 410 已过期一律拒登并跳 P4。
 */
function TicketLoginGate({ children }: { children: React.ReactNode }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const started = useRef(false);
  const [checking, setChecking] = useState(() => /(?:^#|&)ticket=/.test(window.location.hash));

  useEffect(() => {
    if (!checking || started.current) return;
    started.current = true;
    const match = window.location.hash.match(/ticket=([^&]+)/);
    const ticket = match ? decodeURIComponent(match[1]) : '';
    // 立刻从地址栏移除票据，避免被刷新/复制复用
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (!ticket) {
      setChecking(false);
      return;
    }
    api.post<LoginResult>('/auth/ticket', { ticket })
      .then((result) => {
        login(result);
        navigate('/', { replace: true });
        setChecking(false);
      })
      .catch((err: any) => {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        const status = err?.response?.status;
        const msg = err?.response?.data?.message || '登录票据无效、已使用或已过期，请从集成中心重新进入';
        if (status === 400 || status === 409 || status === 410) {
          const rejected = status === 409 ? '该登录票据已兑换'
            : status === 410 ? '该登录票据已过期'
              : '该登录票据签名无效';
          sessionStorage.setItem('ticketRejectedReason', rejected);
          navigate('/p4', { replace: true });
        } else {
          sessionStorage.setItem('ticketLoginError', msg);
          navigate('/login?ticketError=1', { replace: true });
        }
        setChecking(false);
      });
  }, [checking, login, navigate]);

  if (checking) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f6f8fc' }}>
        <Spin size="large" tip="正在验证集成中心登录票据..." />
      </div>
    );
  }
  return <>{children}</>;
}

export default function AppRoutes() {
  const isMobile = useIsMobile();
  return (
    <TicketLoginGate>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/p4" element={<TicketRejectedPage />} />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/dashboard" element={<DashboardRoute />} />
        <Route path="/employee" element={<RoleGuard roles={['EMPLOYEE', 'ADMIN']}><MobileEmployee /></RoleGuard>} />
        <Route path="/plans" element={isMobile ? <MobilePlans /> : <PlansPage />} />
        <Route path="/planning" element={<RoleGuard roles={['SUPERVISOR', 'ADMIN']}>{isMobile ? <MobilePlanning /> : <PlanningPage />}</RoleGuard>} />
        <Route path="/reports" element={isMobile ? <MobileReports /> : <ReportsPage />} />
        <Route path="/worklogs" element={<RoleGuard roles={['STAT', 'ADMIN']}>{isMobile ? <MobileWorkLogs /> : <WorkLogsPage />}</RoleGuard>} />
        <Route path="/attendance" element={<RoleGuard roles={['STAT', 'ADMIN']}>{isMobile ? <MobileAttendance /> : <AttendancePage />}</RoleGuard>} />
        <Route path="/orders" element={<RoleGuard roles={['STAT', 'ADMIN']}>{isMobile ? <MobileOrders /> : <OrdersPage />}</RoleGuard>} />
        <Route path="/injection-reports" element={<RoleGuard roles={['STAT', 'MANAGER', 'VIEWER', 'ADMIN']}><InjectionWorksPage /></RoleGuard>} />
        <Route path="/archives" element={isMobile ? <MobileArchives /> : <ArchivesPage />} />
        <Route path="/admin" element={<RoleGuard roles={['ADMIN']}>{isMobile ? <MobileAdmin /> : <AdminPage />}</RoleGuard>} />
      </Route>
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
    </TicketLoginGate>
  );
}