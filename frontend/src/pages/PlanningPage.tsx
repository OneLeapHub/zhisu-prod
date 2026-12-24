import React, { useEffect, useMemo, useState } from 'react';
import { DatePicker, Button, Table, Tag, Space, Input, Select, InputNumber, message, Empty, Spin, Popconfirm } from 'antd';
import { PlusOutlined, SyncOutlined, SendOutlined, DeleteOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { PlanItem, PlanWo, ProductionPlan } from '../types';
import { num, fmtDateTime } from '../utils/format';

const MACHINES = ['38#', '39#', '40#', '41#', '42#', '43#', '45#', '流水线'];
const STATES = ['待调机', '待换模', '清机换料', '生产', '流水线', '停机'];

export default function PlanningPage() {
  const navigate = useNavigate();
  const [date, setDate] = useState('2026-12-22');
  const [planWos, setPlanWos] = useState<PlanWo[]>([]);
  const [planNo, setPlanNo] = useState('');
  const [draft, setDraft] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [keyword, setKeyword] = useState('');

  const load = async (d = date) => {
    setLoading(true);
    try {
      const [wos, plan] = await Promise.all([
        api.get<PlanWo[]>('/plan-work-orders'),
        api.get<ProductionPlan>('/production-plans', { params: { date: d } }),
      ]);
      setPlanWos(wos || []);
      setPlanNo(plan?.planNo || '');
      setDraft((plan?.items || []).map((it) => ({ ...it, planStatus: '草稿' })));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/bootstrap').then((b: any) => {
      const d = b?.today || '2026-12-22';
      setDate(d);
      load(d);
    }).catch(() => load(date));
  }, []);

  const draftWoSet = useMemo(() => new Set(draft.map((d) => d.woNo)), [draft]);
  const filteredWos = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return planWos;
    return planWos.filter((w) => `${w.planWoNo} ${w.name} ${w.customer} ${w.material} ${w.mold}`.toLowerCase().includes(kw));
  }, [planWos, keyword]);

  const addToDraft = (wo: PlanWo) => {
    if (draftWoSet.has(wo.planWoNo)) return message.info('该工单已在计划草稿中');
    const item: PlanItem = {
      rowId: `pi_${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
      woId: wo.planWoNo,
      woNo: wo.planWoNo,
      machine: '未分配',
      machineState: '待调机',
      name: wo.name,
      material: wo.material,
      finishedState: wo.finished,
      spec: wo.spec,
      qty: num(wo.qty),
      reqQty: num(wo.qty),
      planDate: date,
      startDate: wo.startDate,
      releaseDate: wo.releaseDate,
      sales: wo.sales,
      customer: wo.customer,
      mold: wo.mold,
      process: wo.process,
      remark: wo.remark,
      planStatus: '草稿',
    };
    setDraft((prev) => [...prev, item]);
    message.success(`已加入计划草稿：${wo.name}`);
  };

  const patchItem = (rowId: string, patch: Partial<PlanItem>) => {
    setDraft((prev) => prev.map((it) => (it.rowId === rowId ? { ...it, ...patch } : it)));
  };

  const publish = async () => {
    if (!draft.length) return message.warning('请先从左侧可用工单中添加排产明细');
    const bad = draft.find((it) => !it.machine || it.machine === '未分配');
    if (bad) return message.warning(`明细「${bad.name}」尚未分配机台，不能发布`);
    const noState = draft.find((it) => !it.machineState);
    if (noState) return message.warning(`明细「${noState.name}」缺少机台状态`);
    setPublishing(true);
    try {
      const res = await api.post<ProductionPlan>('/production-plans/publish', { planDate: date, items: draft });
      message.success(`生产计划发布成功：${res?.planNo || ''}`);
      navigate('/plans');
    } finally {
      setPublishing(false);
    }
  };

  const syncWos = async () => {
    setSyncing(true);
    try {
      const res = await api.post<any>('/plan-work-orders/sync');
      message.success(`可用工单同步完成，共 ${res?.totalCount ?? 0} 条`);
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const totalQty = draft.reduce((s, it) => s + num(it.qty), 0);

  return (
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">排产编制</h1>
          <div className="page-sub">
            选择日期 → 从可用工单加入草稿 → 分配机台与机台状态 → 发布生产计划
            {planNo ? ` · 当前已有计划 ${planNo}` : ' · 当前日期尚未发布计划'}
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
          <Button icon={<SyncOutlined />} onClick={syncWos} loading={syncing}>同步可用工单</Button>
          <Popconfirm title="清空当前草稿？" description="不影响已发布计划，清空后可重新编排" onConfirm={() => setDraft([])}>
            <Button danger disabled={!draft.length}>清空草稿</Button>
          </Popconfirm>
          <Button type="primary" icon={<SendOutlined />} onClick={publish} loading={publishing}>发布生产计划</Button>
        </Space>
      </div>

      <Spin spinning={loading}>
        <div className="panel">
          <div className="panel-title">
            <span>① 可用工单（金蝶同步）<Tag style={{ marginLeft: 6 }}>{filteredWos.length} 条</Tag></span>
            <Input.Search
              allowClear
              placeholder="搜索工单号 / 产品 / 客户 / 物料"
              style={{ width: 260 }}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <Table<PlanWo>
            rowKey="planWoNo"
            size="small"
            pagination={{ pageSize: 6, size: 'small', showSizeChanger: false }}
            dataSource={filteredWos}
            locale={{ emptyText: <Empty description="暂无可用工单" /> }}
            scroll={{ x: 1120 }}
            columns={[
              { title: '工单号', dataIndex: 'planWoNo', width: 150 },
              { title: '产品名称', dataIndex: 'name', width: 160, ellipsis: true },
              { title: '物料', dataIndex: 'material', width: 96 },
              { title: '规格', dataIndex: 'spec', width: 150, ellipsis: true },
              { title: '数量', dataIndex: 'qty', width: 76, align: 'right' },
              { title: '开始日期', dataIndex: 'startDate', width: 96 },
              { title: '交期', dataIndex: 'releaseDate', width: 96 },
              { title: '客户', dataIndex: 'customer', width: 128, ellipsis: true },
              { title: '模具', dataIndex: 'mold', width: 110 },
              { title: '备注', dataIndex: 'remark', width: 150, ellipsis: true },
              {
                title: '操作', width: 92, fixed: 'right',
                render: (_: any, r: PlanWo) => (
                  <Button
                    size="small"
                    type="link"
                    icon={<PlusOutlined />}
                    disabled={draftWoSet.has(r.planWoNo)}
                    onClick={() => addToDraft(r)}
                  >
                    {draftWoSet.has(r.planWoNo) ? '已加入' : '加入草稿'}
                  </Button>
                ),
              },
            ]}
          />
        </div>

        <div className="panel">
          <div className="panel-title">
            <span>
              ② 计划草稿（{draft.length} 条，数量合计 {totalQty.toLocaleString()}）
              {planNo && <Tag color="blue" style={{ marginLeft: 8 }}>基于已发布计划 {planNo} 修改，重新发布将覆盖</Tag>}
            </span>
          </div>
          <Table<PlanItem>
            rowKey="rowId"
            size="small"
            pagination={false}
            dataSource={draft}
            locale={{ emptyText: <Empty description="从上方可用工单加入草稿后在此分配机台" /> }}
            scroll={{ x: 1360 }}
            columns={[
              {
                title: '机台', width: 100, fixed: 'left',
                render: (_: any, r: PlanItem) => (
                  <Select
                    size="small"
                    style={{ width: 82 }}
                    value={r.machine}
                    status={!r.machine || r.machine === '未分配' ? 'error' : undefined}
                    options={[{ label: '未分配', value: '未分配' }, ...MACHINES.map((m) => ({ label: m, value: m }))]}
                    onChange={(v) => patchItem(r.rowId, { machine: v })}
                  />
                ),
              },
              {
                title: '机台状态', width: 112,
                render: (_: any, r: PlanItem) => (
                  <Select
                    size="small"
                    style={{ width: 96 }}
                    value={r.machineState}
                    options={STATES.map((s) => ({ label: s, value: s }))}
                    onChange={(v) => patchItem(r.rowId, { machineState: v })}
                  />
                ),
              },
              { title: '工单号', dataIndex: 'woNo', width: 142 },
              { title: '产品名称', dataIndex: 'name', width: 165, ellipsis: true },
              { title: '物料', dataIndex: 'material', width: 88 },
              {
                title: '需求数量', dataIndex: 'reqQty', width: 86, align: 'right',
                render: (v) => <span>{v}</span>,
              },
              {
                title: '计划数量', width: 100, align: 'right',
                render: (_: any, r: PlanItem) => (
                  <InputNumber
                    size="small"
                    style={{ width: 84 }}
                    min={0}
                    value={r.qty}
                    onChange={(v) => patchItem(r.rowId, { qty: num(v) })}
                  />
                ),
              },
              { title: '交期', dataIndex: 'releaseDate', width: 96 },
              { title: '客户', dataIndex: 'customer', width: 130, ellipsis: true },
              {
                title: '计划备注', width: 180,
                render: (_: any, r: PlanItem) => (
                  <Input
                    size="small"
                    value={r.remark}
                    placeholder="排产说明"
                    onChange={(e) => patchItem(r.rowId, { remark: e.target.value })}
                  />
                ),
              },
              {
                title: '操作', width: 76, fixed: 'right',
                render: (_: any, r: PlanItem) => (
                  <Button size="small" danger type="link" icon={<DeleteOutlined />} onClick={() => setDraft((prev) => prev.filter((x) => x.rowId !== r.rowId))}>
                    移除
                  </Button>
                ),
              },
            ]}
          />
          {planNo && (
            <div style={{ marginTop: 8, color: '#7a8d9a', fontSize: 12 }}>
              提示：草稿已载入该日期已发布计划明细，可直接修改机台/数量后重新发布。
            </div>
          )}
        </div>
      </Spin>
    </div>
  );
}