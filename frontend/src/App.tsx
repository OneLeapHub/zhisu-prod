import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Result, Button } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './auth';
import AppLayout from './layout/AppLayout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import PlansPage from './pages/PlansPage';
import PlanningPage from './pages/PlanningPage';
import ReportsPage from './pages/ReportsPage';
import WorkLogsPage from './pages/WorkLogsPage';
import AttendancePage from './pages/AttendancePage';
import OrdersPage from './pages/OrdersPage';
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
  if (hasRole('EMPLOYEE')) return <MobileEmployee />;
  return isMobile ? <MobileDashboard /> : <DashboardPage />;
}

export default function AppRoutes() {
  const isMobile = useIsMobile();
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardRoute />} />
        <Route path="/employee" element={<RoleGuard roles={['EMPLOYEE', 'ADMIN']}><MobileEmployee /></RoleGuard>} />
        <Route path="/plans" element={isMobile ? <MobilePlans /> : <PlansPage />} />
        <Route path="/planning" element={<RoleGuard roles={['SUPERVISOR', 'ADMIN']}>{isMobile ? <MobilePlanning /> : <PlanningPage />}</RoleGuard>} />
        <Route path="/reports" element={isMobile ? <MobileReports /> : <ReportsPage />} />
        <Route path="/worklogs" element={<RoleGuard roles={['STAT', 'ADMIN']}>{isMobile ? <MobileWorkLogs /> : <WorkLogsPage />}</RoleGuard>} />
        <Route path="/attendance" element={<RoleGuard roles={['STAT', 'ADMIN']}>{isMobile ? <MobileAttendance /> : <AttendancePage />}</RoleGuard>} />
        <Route path="/orders" element={<RoleGuard roles={['STAT', 'ADMIN']}>{isMobile ? <MobileOrders /> : <OrdersPage />}</RoleGuard>} />
        <Route path="/archives" element={isMobile ? <MobileArchives /> : <ArchivesPage />} />
        <Route path="/admin" element={<RoleGuard roles={['ADMIN']}>{isMobile ? <MobileAdmin /> : <AdminPage />}</RoleGuard>} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}