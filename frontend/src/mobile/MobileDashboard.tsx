import { beijingToday } from '../beijingDate';
import React, { useEffect, useMemo, useState } from 'react';
import { Spin, message } from 'antd';
import {
  ProjectOutlined, ScheduleOutlined, BarChartOutlined, FormOutlined,
  CalendarOutlined, ProfileOutlined, DatabaseOutlined, RightOutlined,
  ReloadOutlined, RiseOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth';
import { num } from '../utils/format';
import type { CurrentReport, PlanItem, ProductionPlan, ReportRow, WorkOrder } from '../types';

export default function MobileDashboard() {
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const canStat = hasRole('STAT', 'ADMIN');
  const canPlan = hasRole('SUPERVISOR', 'ADMIN');
  const [loading, setLoading] = useState(true);
  const [today, setToday] = useState(beijingToday());
  const [plan, setPlan] = useState<ProductionPlan | null>(null);
  const [report, setReport] = useState<CurrentReport | null>(null);
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [plans, setPlans] = useState<ProductionPlan[]>([]);
  const [changesCount, setChangesCount] = useState(0);

  const load = async () => {
    setLoading(true);
    try {
      const boot = await api.get<any>('/bootstrap');
      const t = boot?.today || beijingToday();
      setToday(t);
      const [p, r, o, pl, ch] = await Promise.all([
        api.get<ProductionPlan>('/production-plans', { params: { date: t } }),
        api.get<CurrentReport>('/reports/current', { params: { date: t } }),
        canStat ? api.get<any>('/work-orders', { params: { size: 200, page: 1 } }) : Promise.resolve({ records: [] }),
        api.get<ProductionPlan[]>('/production-plans/list'),
        api.get<any[]>('/plan-qty-changes'),
      ]);
      setPlan(p);
      setReport(r);
      setOrders(o?.records || []);
      setPlans(pl || []);
      setChangesCount((ch || []).length);
    } catch {
      message.error('工作台数据加载失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const items: PlanItem[] = plan?.items || [];
  const rows: ReportRow[] = report?.rows || [];
  const todayOutput = rows.reduce((s, r) => s + num(r.today), 0);
  const planQty = items.reduce((s, i) => s + num(i.qty), 0);
  const producing = orders.filter((o) => o.status === '生产中').length;
  const waiting = orders.filter((o) => o.status === '待开工').length;

  const weekBars = useMemo(() => {
    const start = new Date(`${today}T00:00:00`);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() - 6 + i);
      const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const p = plans.find((x) => (x.date || x.planDate) === ds);
      const planned = (p?.items || []).reduce((s, it) => s + num(it.qty), 0);
      const key = String(d.getDate());
      const actual = ds === today ? todayOutput : rows.reduce((s, r) => s + num(r.daily?.[key]), 0);
      return { label: `${d.getMonth() + 1}/${d.getDate()}`, planned, actual };
    });
  }, [today, plans, rows, todayOutput]);
  const maxBar = Math.max(1, ...weekBars.flatMap((b) => [b.planned, b.actual]));

  const shortcuts = [
    canPlan && { key: '/planning', label: '排产编制', desc: '安排机台与计划', icon: <ProjectOutlined />, color: '#6366f1' },
    { key: '/plans', label: '生产计划', desc: '查看当日计划', icon: <ScheduleOutlined />, color: '#3b82f6' },
    { key: '/reports', label: '生产报表', desc: '今日产量与达成', icon: <BarChartOutlined />, color: '#8b5cf6' },
    canStat && { key: '/worklogs', label: '报工记录', desc: '登记作业与开工', icon: <FormOutlined />, color: '#4f7df7' },
    canStat && { key: '/attendance', label: '考勤管理', desc: '员工每日考勤', icon: <CalendarOutlined />, color: '#7c5cff' },
    canStat && { key: '/orders', label: '工单管理', desc: '开工与完工进度', icon: <ProfileOutlined />, color: '#d95b8a' },
    { key: '/archives', label: '基础档案', desc: '人员产品设备', icon: <DatabaseOutlined />, color: '#0d9f8a' },
  ].filter(Boolean) as { key: string; label: string; desc: string; icon: React.ReactNode; color: string }[];

  return (
    <div className="m-page">
      <Spin spinning={loading}>
        <section className="m-hero">
          <div className="m-hero-top">
            <div>
              <div className="m-hero-kicker">今日生产概览</div>
              <div className="m-hero-date">{today} · 注塑车间</div>
            </div>
            <button type="button" className="m-hero-refresh" onClick={load}>
              <ReloadOutlined />
            </button>
          </div>
          <div className="m-hero-main">
            <div>
              <div className="m-hero-label">今日报表产量</div>
              <div className="m-hero-value">{todayOutput.toLocaleString()}<span>件</span></div>
            </div>
            <div className="m-hero-pill">
              <RiseOutlined /> {report?.status || '未发布'} · v{report?.version || 0}
            </div>
          </div>
          <div className="m-hero-mini">
            <div>
              <span>今日排产</span>
              <b>{items.length} 条</b>
            </div>
            <div>
              <span>计划合计</span>
              <b>{planQty.toLocaleString()} 件</b>
            </div>
            <div>
              <span>本月变更</span>
              <b>{changesCount} 次</b>
            </div>
            {canStat && (
              <div>
                <span>在制工单</span>
                <b>{producing} 张</b>
              </div>
            )}
          </div>
        </section>

        <section className="m-section">
          <div className="m-section-head">
            <h2>快捷入口</h2>
            <span>{waiting > 0 && canStat ? `待开工 ${waiting} 张` : '常用功能'}</span>
          </div>
          <div className="m-shortcut-grid">
            {shortcuts.map((s) => (
              <button
                key={s.key}
                type="button"
                className="m-shortcut"
                onClick={() => navigate(s.key)}
              >
                <span className="m-shortcut-icon" style={{ color: s.color, background: `${s.color}14` }}>{s.icon}</span>
                <span className="m-shortcut-text">
                  <b>{s.label}</b>
                  <small>{s.desc}</small>
                </span>
                <RightOutlined className="m-shortcut-arrow" />
              </button>
            ))}
          </div>
        </section>

        <section className="m-section">
          <div className="m-section-head">
            <h2>近 7 日走势</h2>
            <span className="m-legend"><i className="plan" /> 计划 <i className="actual" /> 实际</span>
          </div>
          <div className="m-chart-card">
            {weekBars.map((b) => (
              <div className="m-bar-group" key={b.label}>
                <div className="m-bars">
                  <div className="m-bar plan" style={{ height: `${Math.max(4, (b.planned / maxBar) * 84)}px` }} />
                  <div className="m-bar actual" style={{ height: `${Math.max(4, (b.actual / maxBar) * 84)}px` }} />
                </div>
                <span>{b.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="m-section">
          <div className="m-section-head">
            <h2>今日排产明细</h2>
            <button type="button" className="m-link-btn" onClick={() => navigate('/plans')}>
              全部 <RightOutlined />
            </button>
          </div>
          {items.length === 0 ? (
            <div className="m-empty">
              <div className="m-empty-icon"><ScheduleOutlined /></div>
              <div className="m-empty-title">今日暂无已发布计划</div>
              <div className="m-empty-desc">{canPlan ? '去排产编制安排今日生产计划' : '计划发布后会显示在这里'}</div>
              {canPlan && <button type="button" className="m-primary-btn" onClick={() => navigate('/planning')}>去排产编制</button>}
            </div>
          ) : (
            <div className="m-list">
              {items.slice(0, 6).map((it) => (
                <div className="m-plan-mini" key={it.rowId}>
                  <div className="m-machine-badge">{it.machine}</div>
                  <div className="m-plan-mini-body">
                    <div className="m-plan-mini-top">
                      <b>{it.woNo ? (it.name || it.woNo) : '机台状态登记'}</b>
                      <span className="m-state-tag">{it.machineState || '—'}</span>
                    </div>
                    <div className="m-plan-mini-sub">{it.woNo || '不关联工单'} · {it.material || '—'}</div>
                  </div>
                  <div className="m-plan-mini-qty">
                    <b>{it.woNo ? it.qty : '—'}</b>
                    <small>{it.woNo ? `/${it.reqQty}` : '数量'}</small>
                  </div>
                </div>
              ))}
              {items.length > 6 && (
                <button type="button" className="m-ghost-wide" onClick={() => navigate('/plans')}>
                  查看全部 {items.length} 条计划
                </button>
              )}
            </div>
          )}
        </section>
      </Spin>
    </div>
  );
}