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

export default function AppRoutes() {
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
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/plans" element={<PlansPage />} />
        <Route path="/planning" element={<RoleGuard roles={['SUPERVISOR', 'ADMIN']}><PlanningPage /></RoleGuard>} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/worklogs" element={<RoleGuard roles={['STAT', 'ADMIN']}><WorkLogsPage /></RoleGuard>} />
        <Route path="/attendance" element={<RoleGuard roles={['STAT', 'ADMIN']}><AttendancePage /></RoleGuard>} />
        <Route path="/orders" element={<RoleGuard roles={['STAT', 'ADMIN']}><OrdersPage /></RoleGuard>} />
        <Route path="/archives" element={<ArchivesPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}