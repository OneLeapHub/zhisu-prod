import { beijingToday } from '../beijingDate';
import React, { useEffect, useMemo, useState } from 'react';
import { Row, Col, Button, Table, Tag, Space, Spin, Empty } from 'antd';
import { useNavigate } from 'react-router-dom';
import ReactECharts from 'echarts-for-react';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { num } from '../utils/format';
import { useAuth } from '../auth';
import type { PlanItem, ProductionPlan, ReportRow, WorkOrder, CurrentReport } from '../types';

export default function DashboardPage() {
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const canStat = hasRole('STAT', 'ADMIN');
  const [loading, setLoading] = useState(true);
  const [today, setToday] = useState(beijingToday());
  const [plan, setPlan] = useState<ProductionPlan | null>(null);
  const [report, setReport] = useState<CurrentReport | null>(null);
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [plans, setPlans] = useState<ProductionPlan[]>([]);
  const [changesCount, setChangesCount] = useState(0);
  const [meta, setMeta] = useState<Record<string, string>>({});

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const boot = await api.get<any>('/bootstrap');
        const t = boot?.today || beijingToday();
        setToday(t);
        setMeta(boot?.meta || {});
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
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const rows: ReportRow[] = report?.rows || [];
  const items: PlanItem[] = plan?.items || [];
  const todayOutput = rows.reduce((s, r) => s + num(r.today), 0);
  const planQty = items.reduce((s, i) => s + num(i.qty), 0);
  const waiting = orders.filter((o) => o.status === '待开工').length;
  const producing = orders.filter((o) => o.status === '生产中').length;
  const finished = orders.filter((o) => o.status === '已完工').length;

  const trendOption = useMemo(() => {
    const dates = Array.from({ length: 7 }, (_, i) => dayjs(today).subtract(6 - i, 'day'));
    const planSeries = dates.map((d) => {
      const p = plans.find((x) => (x.date || x.planDate) === d.format('YYYY-MM-DD'));
      return (p?.items || []).reduce((s, it) => s + num(it.qty), 0);
    });
    const actualSeries = dates.map((d) => {
      const key = String(d.date());
      return rows.reduce((s, r) => s + num(r.daily?.[key]), 0);
    });
    return {
      tooltip: { trigger: 'axis' },
      legend: { data: ['计划数量', '实际产量'], right: 10, top: 0, textStyle: { fontSize: 12 } },
      grid: { left: 46, right: 20, top: 38, bottom: 28 },
      xAxis: { type: 'category', data: dates.map((d) => d.format('MM-DD')), axisLabel: { fontSize: 12 } },
      yAxis: { type: 'value', axisLabel: { fontSize: 12, color: '#8b96ad' }, splitLine: { lineStyle: { color: '#eef1f8' } } },
      series: [
        { name: '计划数量', type: 'bar', barWidth: 16, data: planSeries, itemStyle: { color: '#6366f1', borderRadius: [6, 6, 2, 2] } },
        { name: '实际产量', type: 'line', smooth: true, data: actualSeries, lineStyle: { color: '#8b5cf6', width: 2.5 }, itemStyle: { color: '#8b5cf6' }, symbolSize: 6 },
      ],
    };
  }, [today, plans, rows]);

  const statusOption = useMemo(() => ({
    tooltip: { trigger: 'item' },
    legend: { bottom: 0, textStyle: { fontSize: 12 } },
    series: [{
      type: 'pie', radius: ['48%', '72%'], center: ['50%', '44%'],
      label: { show: false },
      data: [
        { value: waiting, name: '待开工', itemStyle: { color: '#cbd5e1' } },
        { value: producing, name: '生产中', itemStyle: { color: '#6366f1' } },
        { value: finished, name: '已完工', itemStyle: { color: '#10b981' } },
      ],
    }],
  }), [waiting, producing, finished]);

  return (
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">生产工作台</h1>
          <div className="page-sub">业务日期 {today} · 工单同步 {meta.ordersSyncAt || '—'} · 档案同步 {meta.archiveSyncAt || '—'}</div>
        </div>
        <Space wrap>
          <Button type="primary" onClick={() => navigate('/planning')}>排产编制</Button>
          <Button onClick={() => navigate('/reports')}>查看生产报表</Button>
          {canStat && <Button onClick={() => navigate('/worklogs')}>报工记录</Button>}
          {canStat && <Button onClick={() => navigate('/attendance')}>考勤管理</Button>}
          {canStat && <Button onClick={() => navigate('/orders')}>工单管理</Button>}
        </Space>
      </div>

      <Spin spinning={loading}>
        <div className={canStat ? 'stat-grid stat-grid-5' : 'stat-grid'}>
          <div className="stat-card">
            <div className="stat-label">今日排产明细</div>
            <div className="stat-value">{items.length}<span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>条</span></div>
            <div className="stat-hint">计划数量合计 {planQty.toLocaleString()}</div>
          </div>
          <div className="stat-card accent">
            <div className="stat-label">今日报表产量</div>
            <div className="stat-value">{todayOutput.toLocaleString()}</div>
            <div className="stat-hint">报表状态：{report?.status || '—'} · v{report?.version || 0}</div>
          </div>
          {canStat && (
            <div className="stat-card">
              <div className="stat-label">在制工单</div>
              <div className="stat-value">{producing}<span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>张</span></div>
              <div className="stat-hint">待开工 {waiting} · 已完工 {finished}</div>
            </div>
          )}
          <div className="stat-card warn">
            <div className="stat-label">本月数量变更</div>
            <div className="stat-value">{changesCount}<span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>次</span></div>
            <div className="stat-hint">主管调整计划数量并留痕</div>
          </div>
          {canStat && (
            <div className="stat-card accent">
              <div className="stat-label">工单总量</div>
              <div className="stat-value">{orders.length}<span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>张</span></div>
              <div className="stat-hint">Excel 导出 / 同步均可用</div>
            </div>
          )}
        </div>

        <Row gutter={[16, 16]}>
          <Col xs={24} lg={15}>
            <div className="panel">
              <div className="panel-title">近 7 日计划与实际产量趋势</div>
              <ReactECharts option={trendOption} style={{ height: 260 }} notMerge />
            </div>
          </Col>
          {canStat && (
            <Col xs={24} lg={9}>
              <div className="panel">
                <div className="panel-title">工单状态分布</div>
                {orders.length === 0 ? <Empty description="暂无工单" /> : <ReactECharts option={statusOption} style={{ height: 260 }} notMerge />}
              </div>
            </Col>
          )}
        </Row>

        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-title">
            <span>今日排产明细</span>
            <Button type="link" size="small" onClick={() => navigate('/plans')}>查看全部</Button>
          </div>
          <Table<PlanItem>
            rowKey="rowId"
            size="small"
            pagination={false}
            dataSource={items}
            locale={{ emptyText: <Empty description="今日暂无已发布计划" /> }}
            scroll={{ x: 980 }}
            columns={[
              { title: '机台', dataIndex: 'machine', width: 68 },
              { title: '机台状态', dataIndex: 'machineState', width: 90, render: (v) => <Tag>{v || '—'}</Tag> },
              { title: '工单号', dataIndex: 'woNo', width: 140 },
              { title: '产品名称', dataIndex: 'name', width: 200, render: (v) => <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v}</span> },
              { title: '原料', dataIndex: 'material', width: 86 },
              { title: '需求数量', dataIndex: 'reqQty', width: 86, align: 'right' },
              { title: '当前数量', dataIndex: 'qty', width: 86, align: 'right', render: (v, r) => <b style={{ color: v !== r.reqQty ? '#c2413b' : undefined }}>{v}</b> },
              { title: '客户', dataIndex: 'customer', width: 130, ellipsis: true },
            ]}
          />
        </div>
      </Spin>
    </div>
  );
}