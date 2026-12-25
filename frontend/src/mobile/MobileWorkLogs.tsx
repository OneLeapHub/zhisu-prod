import { beijingToday } from '../beijingDate';
import React, { useEffect, useState } from 'react';
import { DatePicker, Select, Input, Spin, message, Popconfirm, Modal } from 'antd';
import {
  LeftOutlined, RightOutlined, PlusOutlined, SaveOutlined, SyncOutlined,
  ReloadOutlined, ImportOutlined, DeleteOutlined, CalendarOutlined, FormOutlined, CheckOutlined, WarningOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { ProductionPlan, WorkLogRow } from '../types';

const MACHINES = ['38#', '39#', '40#', '41#', '42#', '43#', '45#', '流水线'];
const STATES = ['生产', '流水线', '待调机', '待换模', '待换状态', '待计划', '待人', '修模', '修模堵孔飞边', '修模前膜热流道'];

export default function MobileWorkLogs() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const startWoNo = (searchParams.get('woNo') || '').trim();
  const [date, setDate] = useState(beijingToday());
  const [today, setToday] = useState(beijingToday());
  const [rows, setRows] = useState<WorkLogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [warnOpen, setWarnOpen] = useState(false);

  const pendingStartRows = rows
    .map((r, idx) => ({ r, idx }))
    .filter(({ r }) => !r.started);
  const pendingNames = pendingStartRows.map(({ r, idx }) => String(r.machine || '').trim() || `第${idx + 1}行（未填机台）`);
  const warnTitle = pendingNames.length > 1
    ? `${pendingNames[0]}等 ${pendingNames.length} 台机台未确认开工`
    : `${pendingNames[0] || '当前机台'}未确认开工`;

  const load = async (d = date, applyStart = false) => {
    setLoading(true);
    try {
      const data = await api.get<WorkLogRow[]>('/work-logs', { params: { date: d } });
      let next = (data || []).map((r) => ({ ...r, started: !!r.started, startTime: r.startTime || '' }));
      let dirtyNow = false;
      if (applyStart && startWoNo) {
        const idx = next.findIndex((r) => String(r.woNo || '').trim() === startWoNo);
        if (idx >= 0) {
          if (!next[idx].started || !next[idx].startTime) {
            next = next.map((r, i) => (i === idx
              ? { ...r, started: true, startTime: r.startTime || dayjs().format('HH:mm') }
              : r));
            dirtyNow = true;
            message.info(`已带入工单 ${startWoNo} 的开工状态，请点击保存提交`);
          } else {
            message.info(`工单 ${startWoNo} 已在开工记录中，无需重复登记`);
          }
        } else {
          let machine = '';
          let state = '待调机';
          try {
            const plan = await api.get<ProductionPlan>('/production-plans', { params: { date: d } });
            const it = (plan?.items || []).find((x) => String(x.woNo || '').trim() === startWoNo);
            if (it) {
              machine = it.machine || '';
              state = it.machineState || '待调机';
            }
          } catch { /* 计划不存在时允许手工补填机台 */ }
          next = [...next, {
            rowKey: `wl_${Date.now().toString(36)}`,
            machine,
            state,
            operator: '',
            woNo: startWoNo,
            started: true,
            startTime: dayjs().format('HH:mm'),
          }];
          dirtyNow = true;
          message.info(`已为工单 ${startWoNo} 添加开工记录，请补充作业者后保存`);
        }
        navigate('/worklogs', { replace: true });
      }
      setRows(next);
      setDirty(dirtyNow);
    } catch {
      message.error('报工记录加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/bootstrap').then((b: any) => {
      const d = b?.today || beijingToday();
      setToday(d);
      setDate(d);
      load(d, true);
    }).catch(() => load(date, true));
  }, []);

  const patch = (idx: number, p: Partial<WorkLogRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...p } : r)));
    setDirty(true);
  };

  const addRow = () => {
    setRows((prev) => [...prev, {
      rowKey: `wl_${Date.now().toString(36)}`,
      machine: '',
      state: '待调机',
      operator: '',
      woNo: '',
      started: false,
      startTime: '',
    }]);
    setDirty(true);
  };

  const importFromPlan = async () => {
    setImporting(true);
    try {
      const plan = await api.get<ProductionPlan>('/production-plans', { params: { date } });
      const items = plan?.items || [];
      if (!items.length) return message.info('当日暂无已发布生产计划');
      const existing = new Set(rows.map((r) => r.machine));
      const additions: WorkLogRow[] = [];
      for (const it of items) {
        if (existing.has(it.machine)) continue;
        existing.add(it.machine);
        additions.push({
          rowKey: `wl_${Date.now().toString(36)}${Math.floor(Math.random() * 100)}`,
          machine: it.machine,
          state: it.machineState || '待调机',
          operator: '',
          woNo: it.woNo || '',
          started: false,
          startTime: '',
        });
      }
      if (!additions.length) return message.info('计划机台已全部带入');
      setRows((prev) => [...prev, ...additions]);
      setDirty(true);
      message.success(`已带入 ${additions.length} 个机台`);
    } finally {
      setImporting(false);
    }
  };

  const requestSave = () => {
    if (pendingStartRows.length > 0) {
      setWarnOpen(true);
      return;
    }
    doSave();
  };

  const doSave = async () => {
    setSaving(true);
    try {
      const payloadRows = rows.map((r, idx) => ({
        id: r.rowKey || `wl_${idx}`,
        machine: r.machine,
        state: r.state,
        operator: r.operator,
        woNo: r.woNo,
        started: !!r.started,
        startTime: r.startTime || '',
      }));
      const res = await api.put<any>('/work-logs', { rows: payloadRows }, { params: { date } });
      const started = res?.startedOrders || [];
      if (started.length) {
        message.success(`报工记录已保存，工单 ${started.join('、')} 已自动开工`);
      } else {
        message.success('报工记录已保存');
      }
      await load();
    } finally {
      setSaving(false);
    }
  };

  const syncToReport = async () => {
    if (dirty) return message.warning('请先保存报工记录，再同步到生产报表');
    setSyncing(true);
    try {
      const res = await api.post<any>('/work-logs/sync', { date });
      message.success(`已同步至生产报表，共 ${res?.syncedCount ?? rows.length} 条`);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="m-page">
      <div className="m-page-head">
        <div>
          <h1>报工记录</h1>
          <p>登记作业者与开工状态{dirty ? ' · 有未保存修改' : ''}</p>
        </div>
        <button type="button" className="m-icon-btn" onClick={() => load()}><ReloadOutlined /></button>
      </div>

      <div className="m-date-row">
        <button type="button" className="m-date-arrow" onClick={() => { const d = dayjs(date).subtract(1, 'day').format('YYYY-MM-DD'); setDate(d); load(d); }}>
          <LeftOutlined />
        </button>
        <div className="m-date-picker-wrap">
          <CalendarOutlined />
          <DatePicker
            value={dayjs(date)}
            allowClear={false}
            format="YYYY/MM/DD"
            variant="borderless"
            inputReadOnly
            onChange={(d) => { if (d) { const ds = d.format('YYYY-MM-DD'); setDate(ds); load(ds); } }}
          />
        </div>
        <button type="button" className="m-date-arrow" onClick={() => { const d = dayjs(date).add(1, 'day').format('YYYY-MM-DD'); setDate(d); load(d); }}>
          <RightOutlined />
        </button>
      </div>
      {date !== today && (
        <button type="button" className="m-today-chip" onClick={() => { setDate(today); load(today); }}>回到今天 {today.slice(5)}</button>
      )}

      <div className="m-toolbar-row">
        <button type="button" className="m-soft-btn" onClick={importFromPlan} disabled={importing}>
          <ImportOutlined /> 从计划带入
        </button>
        <button type="button" className="m-soft-btn" onClick={addRow}><PlusOutlined /> 添加机台</button>
      </div>

      <Spin spinning={loading}>
        {rows.length === 0 ? (
          <div className="m-empty">
            <div className="m-empty-icon"><FormOutlined /></div>
            <div className="m-empty-title">当日暂无报工记录</div>
            <div className="m-empty-desc">可以从生产计划带入，或手动添加机台</div>
            <button type="button" className="m-primary-btn" onClick={importFromPlan}>从计划带入</button>
          </div>
        ) : (
          <div className="m-card-list">
            {rows.map((r, idx) => (
              <article className="m-worklog-card" key={r.rowKey || idx}>
                <div className="m-worklog-top">
                  <span className="m-row-index">机台 {idx + 1}</span>
                  <button type="button" className="m-icon-btn danger" onClick={() => { setRows((prev) => prev.filter((_, i) => i !== idx)); setDirty(true); }}>
                    <DeleteOutlined />
                  </button>
                </div>
                <div className="m-form-grid-2">
                  <label>
                    <span>机台</span>
                    <Select
                      size="large"
                      style={{ width: '100%' }}
                      value={r.machine || undefined}
                      placeholder="选择机台"
                      options={MACHINES.map((m) => ({ label: m, value: m }))}
                      onChange={(v) => patch(idx, { machine: v })}
                    />
                  </label>
                  <label>
                    <span>机台状态</span>
                    <Select
                      size="large"
                      style={{ width: '100%' }}
                      value={r.state}
                      options={STATES.map((s) => ({ label: s, value: s }))}
                      onChange={(v) => patch(idx, { state: v })}
                    />
                  </label>
                </div>
                <label className="m-field">
                  <span>工单号</span>
                  <Input size="large" value={r.woNo} placeholder="关联工单号" onChange={(e) => patch(idx, { woNo: e.target.value })} />
                </label>
                <label className="m-field">
                  <span>作业者</span>
                  <Input size="large" value={r.operator} placeholder="填写作业者姓名" onChange={(e) => patch(idx, { operator: e.target.value })} />
                </label>
                <div className="m-worklog-start">
                  <div>
                    <b>是否开工</b>
                    <span>{r.started ? '点击按钮可取消开工' : '点击按钮确认开工'}</span>
                  </div>
                  <button
                    type="button"
                    className={`m-start-btn ${r.started ? 'on' : ''}`}
                    onClick={() => patch(idx, {
                      started: !r.started,
                      startTime: !r.started && !r.startTime ? dayjs().format('HH:mm') : r.startTime,
                    })}
                  >
                    {r.started && <CheckOutlined />}
                    {r.started ? '已开工' : '确认开工'}
                  </button>
                </div>
                {r.started && (
                  <label className="m-field">
                    <span>开始时间</span>
                    <Input size="large" value={r.startTime} placeholder="如 08:10" onChange={(e) => patch(idx, { startTime: e.target.value })} />
                  </label>
                )}
              </article>
            ))}
          </div>
        )}
      </Spin>

      {rows.length > 0 && (
        <div className="m-bottom-actions">
          <button type="button" className="m-soft-btn" disabled={saving} onClick={requestSave}>
            <SaveOutlined /> {saving ? '保存中…' : dirty ? '保存修改 *' : '保存'}
          </button>
          <Popconfirm title="保存后同步到生产报表？" onConfirm={syncToReport}>
            <button type="button" className="m-primary-btn" disabled={syncing}>
              <SyncOutlined spin={syncing} /> 同步报表
            </button>
          </Popconfirm>
        </div>
      )}

      <Modal
        open={warnOpen}
        onCancel={() => setWarnOpen(false)}
        width={468}
        centered
        closable={false}
        footer={null}
        maskClosable={false}
        rootClassName="wl-warn-root"
      >
        <div className="wl-warn-box">
          <div className="wl-warn-icon"><WarningOutlined /></div>
          <h3>{warnTitle}</h3>
          <p>
            以下机台尚未点击「确认开工」：{pendingNames.join('、')}。可返回继续编辑，或仍保存当前记录（未开工的机台不会同步到生产报表）。
          </p>
          <div className="wl-warn-actions">
            <button type="button" className="wl-warn-cancel" onClick={() => setWarnOpen(false)}>继续编辑</button>
            <button type="button" className="wl-warn-confirm" onClick={() => { setWarnOpen(false); doSave(); }}>保存</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}