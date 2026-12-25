import { beijingToday } from '../beijingDate';
import React, { useEffect, useMemo, useState } from 'react';
import { DatePicker, Button, Table, Tag, Space, Input, Select, InputNumber, message, Empty, Spin, Popconfirm, Modal, Descriptions } from 'antd';
import { PlusOutlined, SyncOutlined, SendOutlined, DeleteOutlined, ReloadOutlined, ProjectOutlined, CalendarOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { PlanItem, PlanWo, ProductionPlan } from '../types';
import { num, fmtDate, fmtDateTime } from '../utils/format';
import { clearRevokedDraft, readRevokedDraft } from '../utils/revokedDraft';

const MACHINES = ['38#', '39#', '40#', '41#', '42#', '43#', '45#', '流水线'];
const STATES = ['生产', '流水线', '待调机', '待换模', '待换状态', '待计划', '待人', '修模', '修模堵孔飞边', '修模前膜热流道'];
const WO_STATUS_COLOR: Record<string, string> = { 待生产: 'default', 待开工: 'default', 生产中: 'blue', 已完工: 'green' };
const displayWoStatus = (v?: string | null) => (v === '待开工' ? '待生产' : (v || '—'));

const compareDate = (a?: string | null, b?: string | null) => {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return dayjs(a).valueOf() - dayjs(b).valueOf();
};

export default function PlanningPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [date, setDate] = useState(beijingToday());
  const [planWos, setPlanWos] = useState<PlanWo[]>([]);
  const [planNo, setPlanNo] = useState('');
  const [revokedNo, setRevokedNo] = useState('');
  const [draft, setDraft] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | '待生产' | '生产中'>('all');
  const [detailWo, setDetailWo] = useState<PlanWo | null>(null);
  const [flashDraft, setFlashDraft] = useState(false);
  const [baseDate, setBaseDate] = useState(beijingToday());
  const [statusMachine, setStatusMachine] = useState('38#');
  const [statusState, setStatusState] = useState('待调机');
  const [statusRemark, setStatusRemark] = useState('');

  const load = async (d = date) => {
    setLoading(true);
    try {
      const [wos, plan] = await Promise.all([
        api.get<PlanWo[]>('/plan-work-orders'),
        api.get<ProductionPlan>('/production-plans', { params: { date: d } }),
      ]);
      setPlanWos(wos || []);
      const publishedItems = plan?.items || [];
      if (publishedItems.length > 0) {
        clearRevokedDraft(d);
        setPlanNo(plan?.planNo || '');
        setRevokedNo('');
        setDraft(publishedItems.map((it) => ({ ...it, planStatus: '草稿' })));
      } else {
        const revoked = readRevokedDraft(d);
        if (revoked && revoked.items.length > 0) {
          setPlanNo('');
          setRevokedNo(revoked.planNo || '');
          setDraft(revoked.items.map((it) => ({ ...it, planStatus: '草稿' })));
        } else {
          setPlanNo('');
          setRevokedNo('');
          setDraft([]);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const navDate = (location.state as { date?: string } | null)?.date;
    api.get('/bootstrap').then((b: any) => {
      const today = b?.today || beijingToday();
      const d = navDate || today;
      setBaseDate(today);
      setDate(d);
      load(d);
      if (navDate) navigate(location.pathname, { replace: true, state: null });
    }).catch(() => load(navDate || date));
  }, []);

  const draftWoSet = useMemo(() => new Set(draft.map((d) => d.woNo)), [draft]);
  const filteredWos = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return planWos.filter((w) => {
      const okStatus = statusFilter === 'all'
        || (statusFilter === '待生产' ? ['待开工', '待生产'].includes(w.finished || '') : w.finished === statusFilter);
      if (!okStatus) return false;
      if (!kw) return true;
      return `${w.planWoNo} ${w.name} ${w.customer} ${w.material} ${w.spec} ${w.mold}`.toLowerCase().includes(kw);
    });
  }, [planWos, keyword, statusFilter]);

  const flyToDraft = (sourceEl: HTMLElement | null, label: string) => {
    if (!sourceEl) return;
    const src = sourceEl.getBoundingClientRect();
    const dstEl = document.getElementById('plan-draft-panel');
    const dst = dstEl?.getBoundingClientRect();
    const endX = dst ? dst.left + Math.min(180, dst.width / 2) : window.innerWidth - 150;
    const endY = dst ? Math.max(dst.top + 30, 40) : window.innerHeight - 90;
    const ghost = document.createElement('div');
    ghost.textContent = label;
    ghost.style.cssText = `position:fixed;left:${src.left}px;top:${src.top}px;width:${Math.max(100, Math.min(220, src.width))}px;height:${Math.max(28, src.height)}px;display:flex;align-items:center;justify-content:center;padding:0 10px;border-radius:6px;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;font-size:12px;font-weight:600;z-index:9999;pointer-events:none;box-shadow:0 6px 18px rgba(99,102,241,.28);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
    document.body.appendChild(ghost);
    const dx = endX - src.left;
    const dy = endY - src.top;
    const anim = ghost.animate(
      [
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: `translate(${dx * 0.55}px, ${dy * 0.45 - 46}px) scale(.78) rotate(-4deg)`, opacity: 0.9, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) scale(.2)`, opacity: 0 },
      ],
      { duration: 700, easing: 'cubic-bezier(.22,.75,.25,1)' }
    );
    anim.onfinish = () => ghost.remove();
  };

  const addToDraft = (wo: PlanWo, sourceEl?: HTMLElement | null) => {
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
    flyToDraft(sourceEl || null, wo.name);
    setFlashDraft(true);
    window.setTimeout(() => setFlashDraft(false), 750);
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
      clearRevokedDraft(date);
      setRevokedNo('');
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
  const workOrderCount = draft.filter((it) => !!it.woNo).length;
  const machineCount = new Set(draft.map((it) => it.machine).filter((m) => m && m !== '未分配')).size;
  const quickDates = useMemo(() => [
    { label: '今天', value: baseDate },
    { label: '明天', value: dayjs(baseDate).add(1, 'day').format('YYYY-MM-DD') },
    { label: '后天', value: dayjs(baseDate).add(2, 'day').format('YYYY-MM-DD') },
  ], [baseDate]);

  const switchDate = (ds: string) => {
    setDate(ds);
    load(ds);
  };

  const registerMachineStatus = () => {
    if (!statusMachine) return message.warning('请选择机台');
    const item: PlanItem = {
      rowId: `pi_${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
      woId: '',
      woNo: '',
      machine: statusMachine,
      machineState: statusState,
      name: '',
      material: '',
      qty: 0,
      reqQty: 0,
      planDate: date,
      remark: statusRemark,
      planStatus: '草稿',
    };
    setDraft((prev) => [...prev, item]);
    setStatusRemark('');
    setFlashDraft(true);
    window.setTimeout(() => setFlashDraft(false), 750);
    message.success(`已登记机台 ${statusMachine} 状态：${statusState}`);
  };

  return (
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">排产编制</h1>
          <div className="page-sub">
            选择日期 → 从可用工单加入草稿 → 分配机台与机台状态 → 发布生产计划
            {planNo ? ` · 当前已有计划 ${planNo}` : (revokedNo ? ` · 已撤销计划 ${revokedNo}，内容已退回草稿` : ' · 当前日期尚未发布计划')}
          </div>
        </div>
        <Space wrap>
          <Button icon={<ReloadOutlined />} onClick={() => load()} loading={loading}>刷新</Button>
          <Button icon={<SyncOutlined />} onClick={syncWos} loading={syncing}>同步可用工单</Button>
        </Space>
      </div>

      <Spin spinning={loading}>
        <div className="panel">
          <div className="panel-title">
            <span>① 可用工单（金蝶同步）<Tag style={{ marginLeft: 6 }}>{filteredWos.length} 条</Tag></span>
            <Space wrap size={8}>
              <Select
                value={statusFilter}
                onChange={(v) => setStatusFilter(v)}
                style={{ width: 132 }}
                options={[
                  { value: 'all', label: '全部状态' },
                  { value: '待生产', label: '待生产' },
                  { value: '生产中', label: '生产中' },
                ]}
              />
              <Input.Search
                allowClear
                placeholder="搜索工单号 / 产品 / 客户 / 物料"
                style={{ width: 260 }}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </Space>
          </div>
          <Table<PlanWo>
            rowKey="planWoNo"
            size="small"
            pagination={{ pageSize: 6, size: 'small', showSizeChanger: false }}
            dataSource={filteredWos}
            locale={{ emptyText: <Empty description="暂无可用工单" /> }}
            scroll={{ x: 1120 }}
            columns={[
              {
                title: '工单号', dataIndex: 'planWoNo', width: 150,
                render: (v: string, r: PlanWo) => (
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, fontWeight: 600 }}
                    onClick={() => setDetailWo(r)}
                  >
                    {v}
                  </Button>
                ),
              },
              {
                title: '产品名称', dataIndex: 'name', width: 210,
                render: (v: string, r: PlanWo) => (
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, maxWidth: 190, textAlign: 'left', whiteSpace: 'normal', wordBreak: 'break-word', height: 'auto' }}
                    title="点击自动加入计划草稿"
                    disabled={draftWoSet.has(r.planWoNo)}
                    onClick={(e) => addToDraft(r, e.currentTarget)}
                  >
                    {v}
                  </Button>
                ),
              },
              { title: '物料', dataIndex: 'material', width: 140, render: (v) => <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v || '—'}</span> },
              { title: '规格', dataIndex: 'spec', width: 190, render: (v) => <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v || '—'}</span> },
              { title: '需求数量', dataIndex: 'qty', width: 92, align: 'right' },
              { title: '开工日期', dataIndex: 'startDate', width: 112, sorter: (a, b) => compareDate(a.startDate, b.startDate), sortDirections: ['ascend', 'descend'], render: (v) => fmtDate(v) },
              { title: '下达日期', dataIndex: 'releaseDate', width: 112, sorter: (a, b) => compareDate(a.releaseDate, b.releaseDate), sortDirections: ['ascend', 'descend'], render: (v) => fmtDate(v) },
              { title: '状态', dataIndex: 'finished', width: 86, render: (v) => <Tag color={WO_STATUS_COLOR[v] || 'default'}>{displayWoStatus(v)}</Tag> },
              { title: '客户', dataIndex: 'customer', width: 128, ellipsis: true },
              { title: '模具号', dataIndex: 'mold', width: 120, ellipsis: true },
              { title: '备注', dataIndex: 'remark', width: 150, ellipsis: true },
              {
                title: '操作', width: 92, fixed: 'right',
                render: (_: any, r: PlanWo) => (
                  <Button
                    size="small"
                    type="link"
                    icon={<PlusOutlined />}
                    disabled={draftWoSet.has(r.planWoNo)}
                    onClick={(e) => addToDraft(r, e.currentTarget)}
                  >
                    {draftWoSet.has(r.planWoNo) ? '已加入' : '加入草稿'}
                  </Button>
                ),
              },
            ]}
          />
        </div>

        <div className={`panel draft-panel ${flashDraft ? 'draft-panel-flash' : ''}`} id="plan-draft-panel" style={{ marginTop: 10 }}>
          <div className="draft-head">
            <div>
              <div className="draft-title"><ProjectOutlined /> 编制计划</div>
              <div className="draft-sub">
                用于编排、调整待发布的生产计划草稿 · 支持调整计划日期、机台分配与备注
                {planNo && <Tag color="blue" style={{ marginLeft: 8 }}>基于已发布计划 {planNo} 修改，重新发布将覆盖</Tag>}
                {!planNo && revokedNo && <Tag color="orange" style={{ marginLeft: 8 }}>已撤销计划 {revokedNo}，已退回草稿，可调整后重新发布</Tag>}
              </div>
            </div>
            <Space wrap>
              <Popconfirm title="重置当前草稿？" description="不影响已发布计划，重置后可重新编排" onConfirm={() => { setDraft([]); setRevokedNo(''); clearRevokedDraft(date); message.success('草稿已重置'); }}>
                <Button icon={<ReloadOutlined />} disabled={!draft.length}>重置</Button>
              </Popconfirm>
              <Button type="primary" icon={<SendOutlined />} onClick={publish} loading={publishing}>发布计划</Button>
            </Space>
          </div>

          <div className="draft-chips">
            <span className="draft-chip"><ProjectOutlined /> 工单 <b>{workOrderCount}</b> 项</span>
            <span className="draft-chip">计划合计 <b>{totalQty.toLocaleString()}</b> 件</span>
            <span className="draft-chip">机台 <b>{machineCount}</b> 台</span>
          </div>

          <div className="draft-datebar">
            <div className="draft-date-left">
              <span className="draft-date-label"><CalendarOutlined /> 计划日期</span>
              <DatePicker
                value={dayjs(date)}
                allowClear={false}
                format="YYYY/MM/DD"
                style={{ width: 150 }}
                onChange={(d) => {
                  if (d) switchDate(d.format('YYYY-MM-DD'));
                }}
              />
              {quickDates.map((q) => (
                <Button
                  key={q.value}
                  className={`draft-date-btn ${date === q.value ? 'active' : ''}`}
                  onClick={() => switchDate(q.value)}
                >
                  {q.label} {dayjs(q.value).format('M/D')}
                </Button>
              ))}
            </div>
            <span className="draft-date-hint">切换日期将加载对应日期的独立草稿</span>
          </div>

          <div className="draft-status-row">
            <div className="draft-status-label">
              <b>机台号与状态登记</b>
              <span>登记不关联工单的机台状态（如修模、换模、设备故障）</span>
            </div>
            <Space wrap>
              <Select
                style={{ width: 104 }}
                value={statusMachine}
                options={MACHINES.map((m) => ({ label: m, value: m }))}
                onChange={setStatusMachine}
              />
              <Select
                style={{ width: 168 }}
                value={statusState}
                options={STATES.map((s) => ({ label: s, value: s }))}
                onChange={setStatusState}
              />
              <Input
                style={{ width: 230 }}
                value={statusRemark}
                placeholder="备注（选填，如：下午修模 2h）"
                onChange={(e) => setStatusRemark(e.target.value)}
                onPressEnter={registerMachineStatus}
              />
              <Button type="primary" ghost icon={<PlusOutlined />} onClick={registerMachineStatus}>
                登记到草稿
              </Button>
            </Space>
          </div>

          {draft.length > 0 ? (
          <Table<PlanItem>
            rowKey="rowId"
            size="small"
            pagination={false}
            dataSource={draft}
            locale={{ emptyText: <Empty description="从上方可用工单加入草稿后在此分配机台" /> }}
            scroll={{ x: 1480 }}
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
                title: '机台状态', width: 170,
                render: (_: any, r: PlanItem) => (
                  <Select
                    size="small"
                    style={{ width: 152 }}
                    value={r.machineState}
                    options={STATES.map((s) => ({ label: s, value: s }))}
                    onChange={(v) => patchItem(r.rowId, { machineState: v })}
                  />
                ),
              },
              {
                title: '工单号', dataIndex: 'woNo', width: 142,
                render: (v: string, r: PlanItem) => {
                  if (!v) return <span style={{ color: '#9aa8b3' }}>—</span>;
                  return (
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, fontWeight: 600 }}
                    onClick={() => {
                      const matched = planWos.find((w) => w.planWoNo === v);
                      setDetailWo(matched || {
                        planWoNo: v,
                        name: r.name,
                        material: r.material,
                        finished: r.finishedState || '',
                        spec: r.spec || '',
                        qty: r.reqQty,
                        startDate: r.startDate,
                        releaseDate: r.releaseDate,
                        customer: r.customer,
                        mold: r.mold,
                        process: r.process,
                        remark: r.remark,
                        planRemark: r.remark,
                      });
                    }}
                  >
                    {v}
                  </Button>
                  );
                },
              },
              {
                title: '产品名称', dataIndex: 'name', width: 210,
                render: (v: string, r: PlanItem) => (r.woNo ? <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v || '—'}</span> : <Tag color="orange">机台状态登记</Tag>),
              },
              { title: '物料', dataIndex: 'material', width: 150, render: (v) => <span style={{ display: 'block', whiteSpace: 'normal', wordBreak: 'break-all', lineHeight: 1.6 }}>{v || '—'}</span> },
              {
                title: '需求数量', dataIndex: 'reqQty', width: 86, align: 'right',
                render: (v, r) => <span>{r.woNo ? v : '—'}</span>,
              },
              {
                title: '计划数量', width: 100, align: 'right',
                render: (_: any, r: PlanItem) => (
                  r.woNo ? (
                    <InputNumber
                      size="small"
                      style={{ width: 84 }}
                      min={0}
                      value={r.qty}
                      onChange={(v) => patchItem(r.rowId, { qty: num(v) })}
                    />
                  ) : <span style={{ color: '#9aa8b3' }}>—</span>
                ),
              },
              { title: '下达日期', dataIndex: 'releaseDate', width: 96, render: (v) => v || '—' },
              { title: '客户', dataIndex: 'customer', width: 130, ellipsis: true, render: (v) => v || '—' },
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
          ) : (
            <div className="draft-empty">
              <div className="draft-empty-icon"><ProjectOutlined /></div>
              <div className="draft-empty-title">当前日期暂未添加计划项</div>
              <div className="draft-empty-desc">
                请在上方「可排产工单」中点击品名或「加入草稿」加入本日草稿；<br />
                也可先登记机台状态，或切换其他计划日期。
              </div>
            </div>
          )}
          {planNo && (
            <div style={{ marginTop: 8, color: '#7a8d9a', fontSize: 12 }}>
              提示：草稿已载入该日期已发布计划明细，可直接修改机台/数量后重新发布。
            </div>
          )}
          {!planNo && revokedNo && (
            <div style={{ marginTop: 8, color: '#9a7a3c', fontSize: 12 }}>
              提示：已撤销计划 {revokedNo} 的明细已全部退回草稿，可修改后重新发布，发布成功会生成新的计划单号。
            </div>
          )}
        </div>
      </Spin>

      <Modal
        open={!!detailWo}
        title={`工单详情${detailWo?.planWoNo ? ` · ${detailWo.planWoNo}` : ''}`}
        footer={null}
        width={720}
        onCancel={() => setDetailWo(null)}
      >
        {detailWo && (
          <Descriptions bordered size="small" column={2} styles={{ label: { width: 96 } }}>
            <Descriptions.Item label="工单号">{detailWo.planWoNo || '—'}</Descriptions.Item>
            <Descriptions.Item label="产品名称">{detailWo.name || '—'}</Descriptions.Item>
            <Descriptions.Item label="物料">{detailWo.material || '—'}</Descriptions.Item>
            <Descriptions.Item label="规格">{detailWo.spec || '—'}</Descriptions.Item>
            <Descriptions.Item label="数量">{detailWo.qty ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="完工状态">{detailWo.finished || '—'}</Descriptions.Item>
            <Descriptions.Item label="开工日期">{detailWo.startDate || '—'}</Descriptions.Item>
            <Descriptions.Item label="下达日期">{detailWo.releaseDate || '—'}</Descriptions.Item>
            <Descriptions.Item label="客户">{detailWo.customer || '—'}</Descriptions.Item>
            <Descriptions.Item label="模具号">{detailWo.mold || '—'}</Descriptions.Item>
            <Descriptions.Item label="工艺">{detailWo.process || '—'}</Descriptions.Item>
            <Descriptions.Item label="穴数">{detailWo.cavities ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="销售">{detailWo.sales || '—'}</Descriptions.Item>
            <Descriptions.Item label="备注">{detailWo.remark || '—'}</Descriptions.Item>
            <Descriptions.Item label="计划备注">{detailWo.planRemark || '—'}</Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </div>
  );
}