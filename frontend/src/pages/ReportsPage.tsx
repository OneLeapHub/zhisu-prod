import { beijingToday } from '../beijingDate';
import React, { useEffect, useMemo, useState } from 'react';
import { DatePicker, Button, Table, Tag, Space, InputNumber, message, Drawer, Popconfirm, Empty, Spin, Tooltip } from 'antd';
import { ReloadOutlined, SaveOutlined, SendOutlined, HistoryOutlined, DownloadOutlined, DiffOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { CurrentReport, ProductionPlan, QtyChange, ReportRow } from '../types';
import { exportExcel, fmtDateTime, num } from '../utils/format';

interface GroupCalc {
  planQty: number;
  changeQty: number;
  effectiveQty: number;
  changeCount: number;
}

interface MergedRow extends ReportRow {
  planQty: number;
  changeQty: number;
  effectiveQty: number;
  diff: number;
  rate: number;
  changeCount: number;
  productCumQty: number;
}

export default function ReportsPage() {
  const { hasRole } = useAuth();
  const canEdit = hasRole('STAT', 'ADMIN');
  const hideSummary = hasRole('STAT', 'SUPERVISOR');
  const [date, setDate] = useState(beijingToday());
  const [report, setReport] = useState<CurrentReport | null>(null);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [plans, setPlans] = useState<ProductionPlan[]>([]);
  const [changes, setChanges] = useState<QtyChange[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeProduct, setChangeProduct] = useState('');

  const monthStart = dayjs(date).startOf('month').format('YYYY-MM-DD');
  const currentDay = dayjs(date).format('D');

  const load = async (d = date) => {
    setLoading(true);
    try {
      const [r, pl, ch] = await Promise.all([
        api.get<CurrentReport>('/reports/current', { params: { date: d } }),
        api.get<ProductionPlan[]>('/production-plans/list', { params: { from: dayjs(d).startOf('month').format('YYYY-MM-DD'), to: d } }),
        api.get<QtyChange[]>('/plan-qty-changes', { params: { from: dayjs(d).startOf('month').format('YYYY-MM-DD'), to: d } }),
      ]);
      setReport(r);
      setRows((r?.rows || []).map((x) => ({ ...x, daily: x.daily || {} })));
      setPlans(pl || []);
      setChanges(ch || []);
      setDirty(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/bootstrap').then((b: any) => {
      const d = b?.today || beijingToday();
      setDate(d);
      load(d);
    }).catch(() => load(date));
  }, []);

  const groupMap = useMemo(() => {
    const map = new Map<string, GroupCalc>();
    for (const plan of plans) {
      const pd = plan.date || plan.planDate || '';
      if (pd < monthStart || pd > date) continue;
      for (const it of plan.items || []) {
        const key = `${it.name}|${it.material || ''}`;
        const cur = map.get(key) || { planQty: 0, changeQty: 0, effectiveQty: 0, changeCount: 0 };
        cur.planQty += num(it.reqQty);
        cur.changeQty += num(it.qty) - num(it.reqQty);
        cur.effectiveQty = cur.planQty + cur.changeQty;
        map.set(key, cur);
      }
    }
    for (const c of changes) {
      for (const [key, val] of map.entries()) {
        if (key.startsWith(`${c.productName}|`)) val.changeCount += 1;
      }
    }
    return map;
  }, [plans, changes, monthStart, date]);

  const productCumMap = useMemo(() => {
    const map = new Map<string, number>();
    const dayNo = Number(currentDay);
    for (const r of rows) {
      const key = `${r.product}|${r.material || ''}`;
      let sum = 0;
      for (let d = 1; d <= dayNo; d++) {
        const v = r.daily?.[String(d)];
        sum += v == null ? (d === dayNo ? num(r.today) : 0) : num(v);
      }
      map.set(key, (map.get(key) || 0) + sum);
    }
    return map;
  }, [rows, currentDay]);

  const mergedRows: MergedRow[] = useMemo(() => rows.map((r) => {
    const group = groupMap.get(`${r.product}|${r.material || ''}`);
    const planQty = group ? group.planQty : num(r.orderQty);
    const changeQty = group ? group.changeQty : 0;
    const effectiveQty = planQty + changeQty;
    const todayQty = num(r.today);
    return {
      ...r,
      planQty,
      changeQty,
      effectiveQty,
      diff: effectiveQty - todayQty,
      rate: effectiveQty > 0 ? Math.round((todayQty / effectiveQty) * 1000) / 10 : 0,
      changeCount: group?.changeCount || 0,
      productCumQty: productCumMap.get(`${r.product}|${r.material || ''}`) || 0,
    };
  }), [rows, groupMap, productCumMap]);

  const summary = useMemo(() => {
    const unique = new Map<string, GroupCalc>();
    for (const r of rows) {
      const key = `${r.product}|${r.material || ''}`;
      if (!unique.has(key)) unique.set(key, groupMap.get(key) || { planQty: num(r.orderQty), changeQty: 0, effectiveQty: num(r.orderQty), changeCount: 0 });
    }
    const planSum = Array.from(unique.values()).reduce((s, g) => s + g.planQty, 0);
    const changeSum = Array.from(unique.values()).reduce((s, g) => s + g.changeQty, 0);
    const effective = planSum + changeSum;
    const todaySum = rows.reduce((s, r) => s + num(r.today), 0);
    return { planSum, changeSum, effective, todaySum, diff: effective - todaySum, rate: effective > 0 ? Math.round((todaySum / effective) * 1000) / 10 : 0 };
  }, [rows, groupMap]);

  const updateToday = (idx: number, v: number | null) => {
    setRows((prev) => prev.map((r, i) => i === idx ? { ...r, today: num(v), daily: { ...(r.daily || {}), [currentDay]: num(v) } } : r));
    setDirty(true);
  };

  const updateDaily = (idx: number, day: number, v: number | null) => {
    setRows((prev) => prev.map((r, i) => {
      if (i !== idx) return r;
      const daily = { ...(r.daily || {}), [String(day)]: v === null ? null : num(v) };
      return { ...r, daily, today: day === Number(currentDay) ? num(v) : r.today };
    }));
    setDirty(true);
  };

  const saveDraft = async () => {
    setSaving(true);
    try {
      const res = await api.put<CurrentReport>('/reports/draft', { date, rows });
      setReport(res);
      if (res?.rows) setRows(res.rows.map((x) => ({ ...x, daily: x.daily || {} })));
      setDirty(false);
      message.success('报表草稿已保存');
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    setPublishing(true);
    try {
      const res = await api.post<CurrentReport>('/reports/publish', { date, rows });
      setReport(res);
      setDirty(false);
      message.success(`报表发布成功（v${res.version}），已供后续计划联动统计`);
      await load();
    } finally {
      setPublishing(false);
    }
  };

  const openHistory = async () => {
    setHistoryOpen(true);
    const list = await api.get<any[]>('/reports/history');
    setHistoryRows(list || []);
  };

  const openChanges = (product: string) => {
    setChangeProduct(product);
    setChangeOpen(true);
  };

  const productChanges = changes.filter((c) => c.productName === changeProduct);

  const doExport = () => {
    if (!mergedRows.length) return message.info('暂无报表数据可导出');
    const data = mergedRows.map((r) => {
      const row: Record<string, any> = {
        机台: r.machine,
        状态: r.state,
        作业者: r.operator,
        原料: r.material,
        产品名称: r.product,
        下单日期: r.orderDate,
        计划数量: r.planQty,
        变更数量: r.changeQty,
        变更后的数量: r.effectiveQty,
        变更次数: r.changeCount,
        今日累积: r.today,
        产品累计数量: r.productCumQty,
        差额: r.diff,
        达成率: `${r.rate}%`,
        班次: r.shift,
      };
      for (let d = 1; d <= 31; d++) row[`${d}日`] = r.daily?.[String(d)] ?? '';
      return row;
    });
    exportExcel(data, `注塑生产报表-${date}`, '生产报表');
  };

  const dayColumns: any[] = Array.from({ length: 31 }, (_, i) => i + 1).map((day) => ({
    title: `${day}日`,
    key: `day_${day}`,
    width: 52,
    align: 'center',
    onCell: () => ({ style: day === Number(currentDay) ? { background: '#fff7e6' } : undefined }),
    render: (_: any, __: any, idx: number) => (
      <InputNumber
        size="small"
        controls={false}
        disabled={!canEdit}
        value={rows[idx]?.daily?.[String(day)] ?? null}
        style={{ width: 42 }}
        min={0}
        onChange={(v) => updateDaily(idx, day, v)}
      />
    ),
  }));

  const columns: any[] = [
    { title: '机台', dataIndex: 'machine', width: 58, fixed: 'left' },
    { title: '状态', dataIndex: 'state', width: 74, render: (v: string) => <Tag color={v === '生产' ? 'green' : v === '流水线' ? 'blue' : 'default'}>{v || '—'}</Tag> },
    { title: '作业者', dataIndex: 'operator', width: 70 },
    { title: '原料', dataIndex: 'material', width: 160, render: (v: string) => <span style={{ display: 'block', whiteSpace: 'normal', wordBreak: 'break-all', lineHeight: 1.6 }}>{v || '—'}</span> },
    { title: '产品名称', dataIndex: 'product', width: 200, render: (v: string) => <span style={{ display: 'block', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.6 }}>{v || '—'}</span> },
    {
      title: <Tooltip title="同一机台+产品累积多张下单；生产数量按日期先后依次抵扣，差额=0 自动完工并从下单日期中删除"><span>下单日期</span></Tooltip>,
      dataIndex: 'orderDate', width: 118,
      render: (v: string, r: ReportRow) => {
        const orders = r.orders || [];
        if (!orders.length) return v || '—';
        return (
          <div style={{ lineHeight: 1.5 }}>
            {orders.map((o, i) => (
              <div key={o.key || i} style={{ whiteSpace: 'nowrap' }}>
                <span>{o.date}</span>
                <span style={{ color: '#8a95ab', fontSize: 11, marginLeft: 4 }}>剩{Math.round((o.remain ?? o.qty) * 100) / 100}</span>
              </div>
            ))}
          </div>
        );
      },
    },
    { title: '计划数量', dataIndex: 'planQty', width: 84, align: 'right' },
    {
      title: '变更数量', dataIndex: 'changeQty', width: 82, align: 'right',
      render: (v: number) => v === 0 ? <span style={{ color: '#94a3b8' }}>0</span> : <Tag color={v > 0 ? 'blue' : 'red'}>{v > 0 ? '+' : ''}{v}</Tag>,
    },
    { title: '变更后的数量', dataIndex: 'effectiveQty', width: 102, align: 'right', render: (v: number) => <b>{v}</b> },
    {
      title: '变更次数', dataIndex: 'changeCount', width: 82, align: 'center',
      render: (v: number, r: MergedRow) => v > 0
        ? <Button type="link" size="small" icon={<DiffOutlined />} onClick={() => openChanges(r.product)}>{v} 次</Button>
        : <span style={{ color: '#94a3b8' }}>0</span>,
    },
    {
      title: '今日累积', width: 90, align: 'center',
      render: (_: any, __: MergedRow, idx: number) => (
        <InputNumber
          size="small"
          disabled={!canEdit}
          value={rows[idx]?.today ?? 0}
          style={{ width: 76 }}
          min={0}
          onChange={(v) => updateToday(idx, v)}
        />
      ),
    },
    {
      title: <Tooltip title="同一产品 + 同一用料，白班与夜班 1 日至所选日期的生产数量之和"><span>产品累计数量</span></Tooltip>,
      dataIndex: 'productCumQty',
      width: 112,
      align: 'right',
      render: (v: number) => <b style={{ color: '#4338ca' }}>{v.toLocaleString()}</b>,
    },
    {
      title: '差额', dataIndex: 'diff', width: 78, align: 'right',
      render: (v: number) => <span style={{ color: v > 0 ? '#e05263' : v < 0 ? '#0e9f7a' : '#7e8aa2', fontWeight: 600 }}>{v}</span>,
    },
    {
      title: '达成率', dataIndex: 'rate', width: 74, align: 'right',
      render: (v: number) => <span style={{ fontWeight: 600 }}>{v}%</span>,
    },
    { title: '班次', dataIndex: 'shift', width: 58 },
    ...dayColumns,
  ];

  return (
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">生产报表</h1>
          <div className="page-sub">
            报表日期 {date} · 版本 v{report?.version || 0} · 状态 {report?.status || '未发布'}
            {report?.publishedAt ? ` · 发布 ${fmtDateTime(report.publishedAt)} ${report.publishedBy || ''}` : ''}
            {dirty && <span className="dirty-dot" />}
          </div>
        </div>
        <Space wrap>
          <DatePicker
            value={dayjs(date)}
            allowClear={false}
            onChange={(d) => {
              if (d) {
                const ds = d.format('YYYY-MM-DD');
                setDate(ds);
                load(ds);
              }
            }}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()} loading={loading}>刷新</Button>
          <Button icon={<HistoryOutlined />} onClick={openHistory}>历史版本</Button>
          <Button icon={<DownloadOutlined />} onClick={doExport}>导出 Excel</Button>
          {canEdit && (
            <Button icon={<SaveOutlined />} onClick={saveDraft} loading={saving} disabled={!rows.length}>保存草稿</Button>
          )}
          {canEdit && (
            <Popconfirm title="确认发布该日生产报表？" description="发布后将更新报表版本并归档旧版本" onConfirm={publish}>
              <Button type="primary" icon={<SendOutlined />} loading={publishing} disabled={!rows.length}>发布报表</Button>
            </Popconfirm>
          )}
        </Space>
      </div>

      {!hideSummary && (
      <div className="stat-grid stat-grid-5">
        <div className="stat-card">
          <div className="stat-label">计划数量合计（分组去重）</div>
          <div className="stat-value">{summary.planSum.toLocaleString()}</div>
          <div className="stat-hint">同产品同用料分组累计需求</div>
        </div>
        <div className="stat-card warn">
          <div className="stat-label">变更数量合计</div>
          <div className="stat-value">{summary.changeSum > 0 ? '+' : ''}{summary.changeSum}</div>
          <div className="stat-hint">主管调整差额累计</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">变更后数量</div>
          <div className="stat-value">{summary.effective.toLocaleString()}</div>
          <div className="stat-hint">= 计划数量 + 变更数量</div>
        </div>
        <div className="stat-card accent">
          <div className="stat-label">今日累积产量</div>
          <div className="stat-value">{summary.todaySum.toLocaleString()}</div>
          <div className="stat-hint">差额 {summary.diff} · 达成率 {summary.rate}%</div>
        </div>
        <div className="stat-card accent">
          <div className="stat-label">统计口径</div>
          <div className="stat-value" style={{ fontSize: 16, lineHeight: '30px' }}>计划 − 今日累积</div>
          <div className="stat-hint">差额为正表示尚需生产</div>
        </div>
      </div>
      )}

      <div className="panel">
        <Spin spinning={loading}>
          <div className="panel-title">
            <span>月度产量明细（可横向滚动查看 1–31 日；点击 1–31 日单元格可维护日产量）</span>
            {!canEdit && <Tag>当前角色只读，仅车间统计/管理员可维护</Tag>}
          </div>
          <Table<MergedRow>
            rowKey={(r, idx) => r.id || `${r.machine}-${r.product}-${idx}`}
            size="small"
            bordered
            pagination={false}
            dataSource={mergedRows}
            locale={{ emptyText: <Empty description="暂无报表数据" /> }}
            scroll={{ x: 3280, y: 'calc(100vh - 380px)' }}
            columns={columns}
          />
        </Spin>
      </div>

      <Drawer title="报表历史版本" open={historyOpen} onClose={() => setHistoryOpen(false)} width={680}>
        <Table
          rowKey="id"
          size="small"
          pagination={{ pageSize: 10, size: 'small' }}
          dataSource={historyRows}
          locale={{ emptyText: <Empty description="暂无历史版本" /> }}
          columns={[
            { title: '报表', dataIndex: 'label', ellipsis: true },
            { title: '版本', dataIndex: 'version', width: 64, render: (v) => `v${v}` },
            { title: '状态', dataIndex: 'status', width: 84, render: (v) => <Tag color={v === '已发布' ? 'green' : v === '草稿' ? 'orange' : 'default'}>{v}</Tag> },
            { title: '发布时间', dataIndex: 'publishedAt', width: 140, render: (v) => fmtDateTime(v) },
            { title: '发布人', dataIndex: 'publishedBy', width: 86 },
          ]}
        />
      </Drawer>

      <Drawer title={`变更历史 · ${changeProduct}`} open={changeOpen} onClose={() => setChangeOpen(false)} width={760}>
        <Table<QtyChange>
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={productChanges}
          locale={{ emptyText: <Empty description="该产品本月暂无数量变更" /> }}
          columns={[
            { title: '计划日期', dataIndex: 'planDate', width: 96 },
            { title: '机台', dataIndex: 'machine', width: 64 },
            { title: '变更前', dataIndex: 'beforeQty', width: 74, align: 'right' },
            { title: '差额', dataIndex: 'deltaQty', width: 74, align: 'right', render: (v) => <Tag color={v >= 0 ? 'blue' : 'red'}>{v > 0 ? '+' : ''}{v}</Tag> },
            { title: '变更后', dataIndex: 'afterQty', width: 74, align: 'right' },
            { title: '原因', dataIndex: 'reason', width: 100 },
            { title: '备注', dataIndex: 'remark', ellipsis: true },
            { title: '操作人', dataIndex: 'changedBy', width: 80 },
            { title: '时间', dataIndex: 'changedAt', width: 132, render: (v) => fmtDateTime(v) },
          ]}
        />
      </Drawer>
    </div>
  );
}