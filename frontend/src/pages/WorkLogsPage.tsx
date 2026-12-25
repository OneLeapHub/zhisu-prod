import { beijingToday } from '../beijingDate';
import React, { useEffect, useState } from 'react';
import { DatePicker, Button, Table, Tag, Space, Input, Select, message, Empty, Spin, Modal } from 'antd';
import { PlusOutlined, SaveOutlined, SyncOutlined, DeleteOutlined, ReloadOutlined, ImportOutlined, DownloadOutlined, WarningOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { ProductionPlan, WorkLogRow } from '../types';
import { exportExcel } from '../utils/format';

const STATES = ['生产', '流水线', '待调机', '待换模', '待换状态', '待计划', '待人', '修模', '修模堵孔飞边', '修模前膜热流道'];

export default function WorkLogsPage() {
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const startWoNo = (searchParams.get('woNo') || '').trim();
  const canEdit = hasRole('STAT', 'ADMIN');
  const canSync = hasRole('STAT', 'ADMIN');
  const [date, setDate] = useState(beijingToday());
  const [rows, setRows] = useState<WorkLogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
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
            message.info(`已带入工单 ${startWoNo} 的开工状态，请点击“保存报工记录”提交`);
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
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/bootstrap').then((b: any) => {
      const d = b?.today || beijingToday();
      setDate(d);
      load(d, true);
    }).catch(() => load(date, true));
  }, []);

  const patch = (idx: number, p: Partial<WorkLogRow>) => {
    setRows((prev) => prev.map((r, i) => i === idx ? { ...r, ...p } : r));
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
    const plan = await api.get<ProductionPlan>('/production-plans', { params: { date } });
    const items = plan?.items || [];
    if (!items.length) return message.info('当日暂无已发布生产计划');
    const existingMachines = new Set(rows.map((r) => r.machine));
    const additions: WorkLogRow[] = [];
    for (const it of items) {
      if (existingMachines.has(it.machine)) continue;
      existingMachines.add(it.machine);
      additions.push({
        rowKey: `wl_${Date.now().toString(36)}${Math.floor(Math.random() * 100)}`,
        machine: it.machine,
        state: it.machineState || '待调机',
        operator: '',
        woNo: it.woNo,
        started: false,
        startTime: '',
      });
    }
    if (!additions.length) return message.info('当日计划机台已全部在报工表中');
    setRows((prev) => [...prev, ...additions]);
    setDirty(true);
    message.success(`已从生产计划带入 ${additions.length} 个机台`);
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
    if (dirty) {
      message.warning('请先保存报工记录，再同步到生产报表');
      return;
    }
    setSyncing(true);
    try {
      const res = await api.post<any>('/work-logs/sync', { date });
      message.success(`已同步至生产报表，共 ${res?.syncedCount ?? rows.length} 条`);
    } finally {
      setSyncing(false);
    }
  };

  const doExport = () => {
    if (!rows.length) return message.info('暂无报工记录可导出');
    exportExcel(rows.map((r) => ({
      机台: r.machine,
      状态: r.state,
      作业者: r.operator,
      工单号: r.woNo,
      是否开工: r.started ? '是' : '否',
      开始时间: r.startTime,
    })), `报工记录-${date}`, '报工记录');
  };

  return (
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">报工记录</h1>
          <div className="page-sub">登记当日机台作业者与开工状态，保存后可同步至生产报表{dirty && <span className="dirty-dot" />}</div>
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
          {canEdit && <Button icon={<ImportOutlined />} onClick={importFromPlan}>从当日计划带入机台</Button>}
          {canEdit && <Button icon={<PlusOutlined />} onClick={addRow}>新增机台</Button>}
          <Button icon={<DownloadOutlined />} onClick={doExport}>导出 Excel</Button>
          {canEdit && <Button type="primary" icon={<SaveOutlined />} onClick={requestSave} loading={saving}>保存报工记录</Button>}
          {canSync && (
            <Button icon={<SyncOutlined />} onClick={syncToReport} loading={syncing}>
              同步至生产报表
            </Button>
          )}
        </Space>
      </div>

      <div className="panel">
        <Spin spinning={loading}>
          <div className="panel-title">
            <span>报工明细（{rows.length} 条）</span>
            <Tag color="blue">日期：{date}</Tag>
          </div>
          <Table<WorkLogRow>
            rowKey={(r, i) => (r.rowKey || r.id || String(i)) as string}
            size="small"
            pagination={false}
            dataSource={rows}
            locale={{ emptyText: <Empty description="暂无报工记录，可点击“从当日计划带入机台”或“新增机台”" /> }}
            scroll={{ x: 1020 }}
            columns={[
              {
                title: '机台', width: 110,
                render: (_: any, r: WorkLogRow, idx: number) => (
                  <Input size="small" disabled={!canEdit} value={r.machine} placeholder="如 38#" onChange={(e) => patch(idx, { machine: e.target.value })} />
                ),
              },
              {
                title: '机台状态', width: 128,
                render: (_: any, r: WorkLogRow, idx: number) => (
                  <Select
                    size="small"
                    style={{ width: 112 }}
                    disabled={!canEdit}
                    value={r.state}
                    options={STATES.map((s) => ({ label: s, value: s }))}
                    onChange={(v) => patch(idx, { state: v })}
                  />
                ),
              },
              {
                title: '作业者', width: 130,
                render: (_: any, r: WorkLogRow, idx: number) => (
                  <Input size="small" disabled={!canEdit} value={r.operator} placeholder="作业者姓名" onChange={(e) => patch(idx, { operator: e.target.value })} />
                ),
              },
              {
                title: '工单号', width: 170,
                render: (_: any, r: WorkLogRow, idx: number) => (
                  <Input size="small" disabled={!canEdit} value={r.woNo} placeholder="WO-..." onChange={(e) => patch(idx, { woNo: e.target.value })} />
                ),
              },
              {
                title: '是否开工', width: 110, align: 'center',
                render: (_: any, r: WorkLogRow, idx: number) => (
                  <Button
                    size="small"
                    type={r.started ? 'primary' : 'default'}
                    disabled={!canEdit}
                    title={r.started ? '点击改为未开工' : '点击确认开工'}
                    style={{ minWidth: 88 }}
                    onClick={() => patch(idx, {
                      started: !r.started,
                      startTime: !r.started && !r.startTime ? dayjs().format('HH:mm') : r.startTime,
                    })}
                  >
                    {r.started ? '已开工' : '确认开工'}
                  </Button>
                ),
              },
              {
                title: '开始时间', width: 110,
                render: (_: any, r: WorkLogRow, idx: number) => (
                  <Input size="small" disabled={!canEdit} value={r.startTime} placeholder="HH:mm" onChange={(e) => patch(idx, { startTime: e.target.value })} />
                ),
              },
              {
                title: '操作', width: 78, fixed: 'right',
                render: (_: any, __: WorkLogRow, idx: number) => (
                  <Button
                    size="small"
                    danger
                    type="link"
                    icon={<DeleteOutlined />}
                    disabled={!canEdit}
                    onClick={() => {
                      setRows((prev) => prev.filter((_, i) => i !== idx));
                      setDirty(true);
                    }}
                  >
                    删除
                  </Button>
                ),
              },
            ]}
          />
        </Spin>
      </div>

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