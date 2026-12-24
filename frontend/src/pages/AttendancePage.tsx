import React, { useEffect, useMemo, useState } from 'react';
import {
  DatePicker, Button, Table, Tag, Space, Tabs, Modal, Form, Select, InputNumber, Input, Switch,
  Drawer, message, Empty, Spin, Tooltip,
} from 'antd';
import { SaveOutlined, SyncOutlined, ReloadOutlined, WarningOutlined, DownloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { AttendanceCellData, AttendanceResponse } from '../types';
import { exportExcel, num } from '../utils/format';

const STATUS_OPTIONS = [
  { value: 'present', label: '出勤' },
  { value: 'rest', label: '休息' },
  { value: 'away', label: '请假' },
  { value: 'official', label: '公出' },
  { value: 'personal', label: '事假' },
  { value: 'sick', label: '病假' },
  { value: 'late', label: '迟到' },
  { value: 'early', label: '早退' },
  { value: 'off', label: '未报工' },
  { value: 'absent', label: '缺勤' },
  { value: 'empty', label: '空' },
];

const STATUS_META: Record<string, { label: string; bg: string; color: string }> = {
  present: { label: '出勤', bg: '#e3f5ec', color: '#147a5c' },
  rest: { label: '休息', bg: '#eef1f4', color: '#647987' },
  away: { label: '请假', bg: '#fff1df', color: '#b45309' },
  official: { label: '公出', bg: '#e5f2fa', color: '#0f5c8c' },
  personal: { label: '事假', bg: '#fdeede', color: '#b45309' },
  sick: { label: '病假', bg: '#fde8e7', color: '#b42318' },
  late: { label: '迟到', bg: '#fff4cc', color: '#946200' },
  early: { label: '早退', bg: '#fff4cc', color: '#946200' },
  off: { label: '未报工', bg: '#ffe4dc', color: '#b42318' },
  absent: { label: '缺勤', bg: '#fde2e1', color: '#b42318' },
  empty: { label: '空', bg: '#fafbfc', color: '#b0bcc5' },
};

interface DirtyCell {
  workerGroup: string;
  empId: string;
  empName: string;
  date: string;
  status: string;
  hours: number;
  report: number;
  remark: string;
  orders: any[];
  manual: boolean;
}

export default function AttendancePage() {
  const { hasRole } = useAuth();
  const canEdit = hasRole('STAT', 'SUPERVISOR', 'ADMIN');
  const [month, setMonth] = useState('2026-12');
  const [att, setAtt] = useState<AttendanceResponse | null>(null);
  const [group, setGroup] = useState('worker');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [dirty, setDirty] = useState<Record<string, DirtyCell>>({});
  const [editTarget, setEditTarget] = useState<{ empId: string; date: string; data: AttendanceCellData } | null>(null);
  const [form] = Form.useForm();
  const [anomalyOpen, setAnomalyOpen] = useState(false);
  const [anomalies, setAnomalies] = useState<any[]>([]);
  const [anomalyLoading, setAnomalyLoading] = useState(false);

  const load = async (m = month) => {
    setLoading(true);
    try {
      const data = await api.get<AttendanceResponse>('/attendance', { params: { month: m } });
      setAtt(data);
      setDirty({});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/bootstrap').then((b: any) => {
      const m = b?.attendanceMonth || '2026-12';
      setMonth(m);
      load(m);
    }).catch(() => load(month));
  }, []);

  const days = useMemo(() => {
    const n = dayjs(`${month}-01`).daysInMonth();
    return Array.from({ length: n }, (_, i) => i + 1);
  }, [month]);

  const groupData = att?.data?.[group] || {};
  const empIds = useMemo(() => Object.keys(groupData).sort(), [groupData]);
  const names = att?.names || {};
  const stdMap = att?.std || {};

  const dateKey = (day: number) => `${month}-${String(day).padStart(2, '0')}`;

  const getCell = (empId: string, day: number): AttendanceCellData => {
    return groupData[empId]?.[dateKey(day)] || { status: 'empty', hours: 0, report: 0, remark: '', orders: [], manual: false };
  };

  const openCell = (empId: string, day: number) => {
    if (!canEdit) {
      message.info('仅车间统计 / 系统管理员可维护考勤');
      return;
    }
    const date = dateKey(day);
    const data = getCell(empId, day);
    setEditTarget({ empId, date, data });
    form.setFieldsValue({
      status: data.status || 'empty',
      hours: num(data.hours),
      report: num(data.report),
      remark: data.remark || '',
      manual: !!data.manual,
    });
  };

  const submitCell = async () => {
    if (!editTarget) return;
    const values = await form.validateFields();
    const cell: DirtyCell = {
      workerGroup: group,
      empId: editTarget.empId,
      empName: names[editTarget.empId] || editTarget.empId,
      date: editTarget.date,
      status: values.status,
      hours: num(values.hours),
      report: num(values.report),
      remark: values.remark || '',
      orders: editTarget.data.orders || [],
      manual: !!values.manual,
    };
    setAtt((prev) => {
      if (!prev) return prev;
      const next: AttendanceResponse = JSON.parse(JSON.stringify(prev));
      next.data[group] = next.data[group] || {};
      next.data[group][editTarget.empId] = next.data[group][editTarget.empId] || {};
      next.data[group][editTarget.empId][editTarget.date] = {
        status: cell.status, hours: cell.hours, report: cell.report, remark: cell.remark, orders: cell.orders, manual: cell.manual,
      };
      return next;
    });
    setDirty((prev) => ({ ...prev, [`${editTarget.empId}|${editTarget.date}`]: cell }));
    setEditTarget(null);
  };

  const saveDirty = async () => {
    const cells = Object.values(dirty);
    if (!cells.length) return message.info('没有需要保存的考勤修改');
    setSaving(true);
    try {
      const res = await api.put<any>('/attendance/cells', { month, cells });
      message.success(`考勤已保存，共更新 ${res?.savedCount ?? cells.length} 条`);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const saveStd = async (empId: string, value: number | null) => {
    if (!canEdit) return;
    const stdHours = num(value, 12);
    setAtt((prev) => prev ? { ...prev, std: { ...prev.std, [empId]: stdHours } } : prev);
    if (num(att?.std?.[empId]) === stdHours) return;
    try {
      await api.put('/attendance/std', { month, empId, workerGroup: group, stdHours });
      message.success(`${names[empId] || empId} 标准工时已更新为 ${stdHours}h`, 1);
    } catch {
      // ignore
    }
  };

  const syncFeishu = async () => {
    if (Object.keys(dirty).length) return message.warning('请先保存考勤修改，再同步飞书');
    setSyncing(true);
    try {
      const res = await api.post<any>('/attendance/sync-feishu', { month });
      message.success(`已同步飞书，共 ${res?.syncedCount ?? 0} 天人次`);
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const openAnomalies = async () => {
    setAnomalyOpen(true);
    setAnomalyLoading(true);
    try {
      const list = await api.get<any[]>('/attendance/anomalies', { params: { month } });
      setAnomalies(list || []);
    } finally {
      setAnomalyLoading(false);
    }
  };

  const doExport = () => {
    if (!empIds.length) return message.info('暂无考勤数据可导出');
    const data = empIds.map((empId) => {
      const row: Record<string, any> = { 工号: empId, 姓名: names[empId] || empId, 标准工时: stdMap[empId] ?? 12 };
      days.forEach((day) => {
        const c = getCell(empId, day);
        const meta = STATUS_META[c.status] || STATUS_META.empty;
        row[`${day}日`] = c.status === 'present' || num(c.report) > 0 ? `${meta.label} ${num(c.report)}/${num(c.hours)}h` : meta.label;
      });
      return row;
    });
    exportExcel(data, `考勤表-${month}`, '考勤');
  };

  const dirtySet = useMemo(() => new Set(Object.keys(dirty)), [dirty]);

  const dayColumns: any[] = days.map((day) => ({
    title: `${day}`,
    key: `d_${day}`,
    width: 56,
    align: 'center',
    render: (_: any, empId: string) => {
      const c = getCell(empId, day);
      const meta = STATUS_META[c.status] || STATUS_META.empty;
      const isDirty = dirtySet.has(`${empId}|${dateKey(day)}`);
      const showHours = ['present', 'late', 'early', 'off'].includes(c.status) || num(c.report) > 0;
      return (
        <Tooltip title={`${dateKey(day)} ${meta.label}${isDirty ? '（未保存）' : ''} 出勤${num(c.hours)}h / 报工${num(c.report)}h${c.remark ? ` · ${c.remark}` : ''}`}>
          <div
            className={`att-cell ${canEdit ? '' : 'readonly'}`}
            style={{ background: meta.bg, color: meta.color }}
            onClick={() => openCell(empId, day)}
          >
            <span>{meta.label}{isDirty && <span className="dirty-dot" />}</span>
            {showHours && <span className="att-hours">{num(c.report)}/{num(c.hours)}</span>}
          </div>
        </Tooltip>
      );
    },
  }));

  const columns: any[] = [
    {
      title: '员工', width: 130, fixed: 'left',
      render: (_: any, empId: string) => (
        <div>
          <div style={{ fontWeight: 600, color: '#17384d' }}>{names[empId] || empId}</div>
          <div style={{ fontSize: 11, color: '#8093a0' }}>{empId}</div>
        </div>
      ),
    },
    {
      title: '标准工时', width: 82, fixed: 'left',
      render: (_: any, empId: string) => (
        <InputNumber
          size="small"
          style={{ width: 56 }}
          min={0}
          max={24}
          disabled={!canEdit}
          value={stdMap[empId] ?? 12}
          onChange={(v) => setAtt((prev) => prev ? { ...prev, std: { ...prev.std, [empId]: num(v, 12) } } : prev)}
          onBlur={(e) => saveStd(empId, num((e.target as HTMLInputElement).value, 12))}
        />
      ),
    },
    ...dayColumns,
  ];

  return (
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">考勤管理</h1>
          <div className="page-sub">
            月份 {month} · 最近保存 {att?.savedAt || '—'} · 最近同步飞书 {att?.feishuLastSync || '—'}
            {Object.keys(dirty).length > 0 && <span className="dirty-dot" />}
          </div>
        </div>
        <Space wrap>
          <DatePicker
            picker="month"
            value={dayjs(`${month}-01`)}
            allowClear={false}
            onChange={(d) => {
              if (d) {
                const m = d.format('YYYY-MM');
                setMonth(m);
                load(m);
              }
            }}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()} loading={loading}>刷新</Button>
          <Button icon={<WarningOutlined />} onClick={openAnomalies}>异常统计</Button>
          <Button icon={<DownloadOutlined />} onClick={doExport}>导出 Excel</Button>
          {canEdit && (
            <Button type="primary" icon={<SaveOutlined />} onClick={saveDirty} loading={saving}>
              保存考勤{Object.keys(dirty).length > 0 ? `（${Object.keys(dirty).length}）` : ''}
            </Button>
          )}
          {canEdit && <Button icon={<SyncOutlined />} onClick={syncFeishu} loading={syncing}>同步飞书</Button>}
        </Space>
      </div>

      <div className="panel">
        <Spin spinning={loading}>
          <Tabs
            activeKey={group}
            onChange={setGroup}
            items={[
              { key: 'worker', label: `生产员工（${Object.keys(att?.data?.worker || {}).length} 人）` },
              { key: 'mgmt', label: `管理辅助（${Object.keys(att?.data?.mgmt || {}).length} 人）` },
            ]}
          />
          <Table<string>
            rowKey={(empId) => empId}
            size="small"
            bordered
            pagination={false}
            dataSource={empIds}
            locale={{ emptyText: <Empty description="该分组暂无考勤数据" /> }}
            scroll={{ x: 140 + 82 + days.length * 56, y: 'calc(100vh - 330px)' }}
            columns={columns}
          />
          <div className="legend-row">
            {Object.entries(STATUS_META).map(([k, m]) => (
              <span className="legend-chip" key={k}>
                <span className="legend-dot" style={{ background: m.bg, border: `1px solid ${m.color}33` }} />
                {m.label}
              </span>
            ))}
            <span className="legend-chip" style={{ marginLeft: 8 }}>格内数值：报工工时 / 出勤工时；点击单元格可编辑</span>
          </div>
        </Spin>
      </div>

      <Modal
        title={editTarget ? `编辑考勤 · ${names[editTarget.empId] || editTarget.empId} · ${editTarget.date}` : '编辑考勤'}
        open={!!editTarget}
        onCancel={() => setEditTarget(null)}
        onOk={submitCell}
        okText="确定"
      >
        <Form form={form} layout="vertical">
          <Form.Item name="status" label="考勤状态" rules={[{ required: true }]}>
            <Select options={STATUS_OPTIONS} />
          </Form.Item>
          <Space size={12} style={{ width: '100%' }}>
            <Form.Item name="hours" label="出勤工时（小时）">
              <InputNumber min={0} max={24} step={0.5} style={{ width: 150 }} />
            </Form.Item>
            <Form.Item name="report" label="报工工时（小时）">
              <InputNumber min={0} max={24} step={0.5} style={{ width: 150 }} />
            </Form.Item>
          </Space>
          <Form.Item name="remark" label="备注">
            <Input placeholder="请假原因、异常说明等" />
          </Form.Item>
          <Form.Item name="manual" label="手动调整" valuePropName="checked">
            <Switch checkedChildren="是" unCheckedChildren="否" />
          </Form.Item>
          {editTarget?.data?.orders?.length ? (
            <div style={{ background: '#f5f8fa', padding: '8px 10px', borderRadius: 4, fontSize: 12, color: '#506775' }}>
              关联报工工单：{editTarget.data.orders.map((o: any) => `${o.no} ${o.product || ''} ${o.hours || 0}h`).join('；')}
            </div>
          ) : null}
        </Form>
      </Modal>

      <Drawer title={`考勤异常统计 · ${month}`} open={anomalyOpen} onClose={() => setAnomalyOpen(false)} width={760}>
        <div style={{ marginBottom: 10, color: '#647987', fontSize: 12 }}>
          判定口径：出勤/迟到/早退/未报工状态下，报工 0h 为“应报未报”，低于标准工时为“工时不足”，高于标准工时为“超额报工”。
        </div>
        <Table
          rowKey={(r: any) => `${r.empId}-${r.date}-${r.type}`}
          size="small"
          loading={anomalyLoading}
          dataSource={anomalies}
          pagination={{ pageSize: 12, size: 'small' }}
          locale={{ emptyText: <Empty description="本月暂无考勤异常" /> }}
          columns={[
            { title: '日期', dataIndex: 'date', width: 96 },
            { title: '工号', dataIndex: 'empId', width: 82 },
            { title: '姓名', dataIndex: 'empName', width: 88 },
            {
              title: '异常类型', dataIndex: 'type', width: 100,
              render: (v) => <Tag color={v === '应报未报' ? 'red' : v === '工时不足' ? 'orange' : 'blue'}>{v}</Tag>,
            },
            { title: '状态', dataIndex: 'status', width: 76, render: (v) => STATUS_META[v]?.label || v },
            { title: '标准工时', dataIndex: 'stdHours', width: 82, align: 'right' },
            { title: '报工工时', dataIndex: 'reportHours', width: 82, align: 'right' },
          ]}
        />
      </Drawer>
    </div>
  );
}