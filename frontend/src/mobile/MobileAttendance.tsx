import { beijingToday } from '../beijingDate';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Spin, Select, InputNumber, Input, Modal, message, Popconfirm } from 'antd';
import {
  ReloadOutlined, SyncOutlined, WarningOutlined, CalendarOutlined, CheckCircleOutlined, SaveOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/client';
import type { AttendanceCellData, AttendanceResponse } from '../types';
import { num } from '../utils/format';
import { registerNavigationGuard } from '../utils/navigationGuard';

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

export default function MobileAttendance() {
  const [month, setMonth] = useState('2026-12');
  const [today, setToday] = useState(beijingToday());
  const [att, setAtt] = useState<AttendanceResponse | null>(null);
  const [group, setGroup] = useState<'worker' | 'mgmt'>('worker');
  const [day, setDay] = useState(22);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [editTarget, setEditTarget] = useState<{ empId: string; date: string; data: AttendanceCellData } | null>(null);
  const [status, setStatus] = useState('empty');
  const [hours, setHours] = useState<number>(0);
  const [report, setReport] = useState<number>(0);
  const [remark, setRemark] = useState('');
  const [anomalyOpen, setAnomalyOpen] = useState(false);
  const [anomalies, setAnomalies] = useState<any[]>([]);
  const [anomalyLoading, setAnomalyLoading] = useState(false);
  const [dirtyCells, setDirtyCells] = useState<Record<string, { group: 'worker' | 'mgmt'; empId: string; date: string; cell: AttendanceCellData }>>({});
  const [savingAll, setSavingAll] = useState(false);
  const [leavePrompt, setLeavePrompt] = useState<{ text: string; confirmText: string } | null>(null);
  const dayStripRef = useRef<HTMLDivElement | null>(null);
  const leaveResolveRef = useRef<((ok: boolean) => void) | null>(null);
  const leaveActionRef = useRef<(() => void | Promise<void>) | null>(null);
  const dirtyCount = Object.keys(dirtyCells).length;
  const dirtyRef = useRef(false);
  dirtyRef.current = dirtyCount > 0;

  const askLeave = (text: string, confirmText: string, action?: () => void | Promise<void>) => (
    new Promise<boolean>((resolve) => {
      leaveResolveRef.current = resolve;
      leaveActionRef.current = action || null;
      setLeavePrompt({ text, confirmText });
    })
  );

  const cancelLeave = () => {
    setLeavePrompt(null);
    const resolve = leaveResolveRef.current;
    leaveResolveRef.current = null;
    leaveActionRef.current = null;
    resolve?.(false);
  };

  const confirmLeave = async () => {
    const resolve = leaveResolveRef.current;
    const action = leaveActionRef.current;
    leaveResolveRef.current = null;
    leaveActionRef.current = null;
    setLeavePrompt(null);
    if (action) await action();
    resolve?.(true);
  };

  useEffect(() => {
    const unregister = registerNavigationGuard(() => {
      if (!dirtyRef.current) return true;
      return askLeave('离开页面将丢失尚未保存的考勤修改，是否继续离开？', '放弃修改并离开');
    });
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unregister();
      window.removeEventListener('beforeunload', onBeforeUnload);
      leaveResolveRef.current?.(false);
      leaveResolveRef.current = null;
    };
  }, []);

  const load = async (m = month) => {
    setLoading(true);
    try {
      const data = await api.get<AttendanceResponse>('/attendance', { params: { month: m } });
      setAtt(data);
      setDirtyCells({});
    } catch {
      message.error('考勤数据加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/bootstrap').then((b: any) => {
      const m = b?.attendanceMonth || '2026-12';
      const t = b?.today || beijingToday();
      setToday(t);
      setMonth(m);
      setDay(t.startsWith(m) ? dayjs(t).date() : 1);
      load(m);
    }).catch(() => load(month));
  }, []);

  const days = useMemo(() => {
    const n = dayjs(`${month}-01`).daysInMonth();
    return Array.from({ length: n }, (_, i) => i + 1);
  }, [month]);

  useEffect(() => {
    const active = dayStripRef.current?.querySelector<HTMLElement>('.m-day-chip.active');
    if (active) active.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [day, month, loading]);
  const names = att?.names || {};
  const stdMap = att?.std || {};
  const groupData = att?.data?.[group] || {};
  const empIds = useMemo(() => Object.keys(groupData).sort(), [groupData]);
  const dateKey = `${month}-${String(day).padStart(2, '0')}`;

  const getCell = (empId: string): AttendanceCellData => (
    groupData[empId]?.[dateKey] || { status: 'empty', hours: 0, report: 0, remark: '', orders: [], manual: false }
  );

  const openEdit = (empId: string) => {
    const data = getCell(empId);
    setEditTarget({ empId, date: dateKey, data });
    setStatus(data.status || 'empty');
    setHours(num(data.hours));
    setReport(num(data.report));
    setRemark(data.remark || '');
  };

  const applyCell = (g: 'worker' | 'mgmt', empId: string, date: string, next: AttendanceCellData) => {
    setAtt((prev) => {
      if (!prev) return prev;
      const nextData = { ...(prev.data[g] || {}) };
      nextData[empId] = { ...(nextData[empId] || {}), [date]: next };
      return { ...prev, data: { ...prev.data, [g]: nextData } };
    });
    setDirtyCells((dirty) => ({
      ...dirty,
      [`${g}|${empId}|${date}`]: { group: g, empId, date, cell: next },
    }));
  };

  const saveCell = () => {
    if (!editTarget) return;
    const prev = editTarget.data;
    const next: AttendanceCellData = {
      ...prev,
      status,
      hours: num(hours),
      report: num(report),
      remark: remark.trim(),
      orders: prev.orders || [],
      manual: true,
    };
    applyCell(group, editTarget.empId, editTarget.date, next);
    setEditTarget(null);
    message.success('已修改，请点击“保存考勤”提交');
  };

  const saveAll = async () => {
    if (!dirtyCount || savingAll) return;
    const entries = Object.values(dirtyCells);
    setSavingAll(true);
    try {
      const cells = entries.map(({ group: g, empId, date, cell }) => ({
        workerGroup: g,
        empId,
        empName: names[empId] || empId,
        date,
        status: cell.status,
        hours: num(cell.hours),
        report: num(cell.report),
        remark: cell.remark || '',
        orders: cell.orders || [],
        manual: !!cell.manual,
      }));
      await api.put('/attendance/cells', { month, cells });
      setDirtyCells({});
      message.success(`考勤已保存，共提交 ${entries.length} 处修改`);
    } catch {
      message.error('考勤保存失败，请检查网络后重试');
    } finally {
      setSavingAll(false);
    }
  };

  const runSyncFeishu = async () => {
    setSyncing(true);
    try {
      const res = await api.post<any>('/attendance/sync-feishu', { month });
      message.success(`已同步飞书，共 ${res?.syncedCount ?? 0} 天人次`);
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const syncFeishu = async () => {
    if (dirtyCount > 0) {
      await askLeave(
        '同步飞书会刷新考勤数据，将丢失尚未保存的考勤修改，是否继续？',
        '放弃修改并同步',
        async () => { setDirtyCells({}); await runSyncFeishu(); },
      );
      return;
    }
    await runSyncFeishu();
  };

  const changeMonth = async (m: string) => {
    if (!m || m === month) return;
    const applyMonth = async () => {
      setMonth(m);
      setDay(today.startsWith(m) ? dayjs(today).date() : 1);
      await load(m);
    };
    if (dirtyCount > 0) {
      await askLeave(
        '切换月份后将丢失尚未保存的修改，是否继续？',
        '放弃修改并切换',
        async () => { setDirtyCells({}); await applyMonth(); },
      );
      return;
    }
    await applyMonth();
  };

  const refreshWithGuard = async () => {
    if (dirtyCount > 0) {
      await askLeave(
        '刷新将丢失尚未保存的考勤修改，是否继续？',
        '放弃修改并刷新',
        async () => { setDirtyCells({}); await load(); },
      );
      return;
    }
    await load();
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

  const presentCount = empIds.filter((id) => ['present', 'late', 'early'].includes(getCell(id).status)).length;
  const abnormalCount = empIds.filter((id) => ['absent', 'off', 'sick', 'personal'].includes(getCell(id).status)).length;

  return (
    <div className="m-page">
      <div className="m-page-head">
        <div>
          <h1>考勤管理 {dirtyCount > 0 && <span className="m-att-dirty">有未保存修改 · {dirtyCount} 处</span>}</h1>
          <p>按天查看员工考勤 · 点击卡片可编辑</p>
        </div>
        <button type="button" className="m-icon-btn" onClick={refreshWithGuard}><ReloadOutlined /></button>
      </div>

      <div className="m-att-month-row">
        <div className="m-date-picker-wrap">
          <CalendarOutlined />
          <input
            className="m-month-input"
            type="month"
            value={month}
            onChange={(e) => changeMonth(e.target.value)}
          />
        </div>
        <div className="m-att-summary">
          <span>出勤 <b>{presentCount}</b></span>
          <span>异常 <b className={abnormalCount ? 'minus' : ''}>{abnormalCount}</b></span>
        </div>
      </div>

      <div className="m-seg">
        <button type="button" className={group === 'worker' ? 'active' : ''} onClick={() => setGroup('worker')}>
          生产员工 <em>{Object.keys(att?.data?.worker || {}).length}</em>
        </button>
        <button type="button" className={group === 'mgmt' ? 'active' : ''} onClick={() => setGroup('mgmt')}>
          管理辅助 <em>{Object.keys(att?.data?.mgmt || {}).length}</em>
        </button>
      </div>

      <div className="m-day-strip" ref={dayStripRef}>
        {days.map((d) => {
          const isToday = today === `${month}-${String(d).padStart(2, '0')}`;
          return (
            <button
              key={d}
              type="button"
              className={`m-day-chip ${day === d ? 'active' : ''} ${isToday ? 'today' : ''}`}
              onClick={() => setDay(d)}
            >
              <span>{d}</span>
              <small>{isToday ? '今天' : dayjs(`${month}-${String(d).padStart(2, '0')}`).format('ddd')}</small>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className="m-primary-btn full m-att-save-all"
        disabled={!dirtyCount || savingAll}
        onClick={saveAll}
      >
        <SaveOutlined /> {savingAll ? '保存中…' : dirtyCount ? `保存考勤（${dirtyCount}）` : '保存考勤'}
      </button>

      <div className="m-toolbar-row">
        <button type="button" className="m-soft-btn" onClick={openAnomalies}><WarningOutlined /> 异常统计</button>
        <Popconfirm title="从飞书同步本月考勤？" onConfirm={syncFeishu}>
          <button type="button" className="m-soft-btn" disabled={syncing}><SyncOutlined spin={syncing} /> 同步飞书</button>
        </Popconfirm>
      </div>

      <Spin spinning={loading}>
        {empIds.length === 0 ? (
          <div className="m-empty">
            <div className="m-empty-icon"><CalendarOutlined /></div>
            <div className="m-empty-title">该分组暂无考勤数据</div>
          </div>
        ) : (
          <div className="m-card-list">
            {empIds.map((empId) => {
              const c = getCell(empId);
              const meta = STATUS_META[c.status] || STATUS_META.empty;
              const showHours = ['present', 'late', 'early', 'off'].includes(c.status) || num(c.report) > 0;
              return (
                <button
                  type="button"
                  className="m-att-card"
                  key={empId}
                  onClick={() => openEdit(empId)}
                >
                  <div className="m-att-avatar">{(names[empId] || empId).slice(0, 1)}</div>
                  <div className="m-att-body">
                    <div className="m-att-name">
                      <b>{names[empId] || empId}</b>
                      <span>{empId} · 标准 {stdMap[empId] ?? 12}h</span>
                    </div>
                    {c.remark && <div className="m-att-remark">{c.remark}</div>}
                  </div>
                  <div className="m-att-right">
                    <span className="m-att-status" style={{ background: meta.bg, color: meta.color }}>{meta.label}</span>
                    {showHours && <small>报工 {num(c.report)} / 出勤 {num(c.hours)}h</small>}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Spin>

      <Modal
        open={!!editTarget}
        title={editTarget ? `编辑考勤 · ${names[editTarget.empId] || editTarget.empId} · ${editTarget.date}` : '编辑考勤'}
        onCancel={() => setEditTarget(null)}
        footer={null}
        centered
        width="92%"
      >
        <div className="m-form">
          <label>
            <span>考勤状态</span>
            <Select
              size="large"
              style={{ width: '100%' }}
              value={status}
              options={STATUS_OPTIONS}
              onChange={setStatus}
            />
          </label>
          <div className="m-form-grid-2">
            <label>
              <span>出勤工时</span>
              <InputNumber size="large" min={0} max={24} step={0.5} style={{ width: '100%' }} value={hours} onChange={(v) => setHours(num(v))} />
            </label>
            <label>
              <span>报工工时</span>
              <InputNumber size="large" min={0} max={24} step={0.5} style={{ width: '100%' }} value={report} onChange={(v) => setReport(num(v))} />
            </label>
          </div>
          <label>
            <span>备注</span>
            <Input.TextArea rows={3} value={remark} placeholder="填写备注（选填）" onChange={(e) => setRemark(e.target.value)} />
          </label>
          <button type="button" className="m-primary-btn full" onClick={saveCell}>
            <CheckCircleOutlined /> 确定
          </button>
        </div>
      </Modal>

      <Modal open={anomalyOpen} title={`考勤异常统计 · ${month}`} footer={null} onCancel={() => setAnomalyOpen(false)} centered width="92%">
        <Spin spinning={anomalyLoading}>
          {anomalies.length === 0 ? (
            <div className="m-empty small"><div className="m-empty-title">本月暂无考勤异常</div></div>
          ) : (
            <div className="m-history-list">
              {anomalies.map((a, i) => (
                <div className="m-history-item" key={i}>
                  <div className="m-history-top">
                    <b>{a.empName || a.empId || '员工'}</b>
                    <span className="minus">{a.count ?? a.days ?? ''}</span>
                  </div>
                  <div className="m-history-sub">{a.detail || a.remark || a.status || '—'}</div>
                </div>
              ))}
            </div>
          )}
        </Spin>
      </Modal>

      <Modal
        open={!!leavePrompt}
        footer={null}
        closable={false}
        maskClosable={false}
        centered
        width="88%"
        className="m-leave-modal"
      >
        <div className="m-leave-box">
          <div className="m-leave-icon"><WarningOutlined /></div>
          <h3>当前考勤有未保存的修改</h3>
          <p>{leavePrompt?.text || '离开页面将丢失尚未保存的考勤修改，是否继续离开？'}</p>
          <div className="m-leave-actions">
            <button type="button" className="m-soft-btn" onClick={cancelLeave}>取消</button>
            <button type="button" className="m-primary-btn" onClick={confirmLeave}>{leavePrompt?.confirmText || '放弃修改并离开'}</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}