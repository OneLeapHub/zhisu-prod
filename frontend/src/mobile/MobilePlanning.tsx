import React, { useEffect, useMemo, useState } from 'react';
import { DatePicker, Select, Input, InputNumber, Spin, message, Popconfirm } from 'antd';
import {
  PlusOutlined, SyncOutlined, ReloadOutlined, SearchOutlined,
  DeleteOutlined, SendOutlined, ProjectOutlined, CalendarOutlined, DownOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { PlanItem, PlanWo, ProductionPlan } from '../types';
import { num } from '../utils/format';

const MACHINES = ['38#', '39#', '40#', '41#', '42#', '43#', '45#', '流水线'];
const STATES = ['生产', '流水线', '待调机', '待换模', '待换状态', '待计划', '待人', '修模', '修模堵孔飞边', '修模前膜热流道'];

export default function MobilePlanning() {
  const navigate = useNavigate();
  const [date, setDate] = useState('2026-12-22');
  const [baseDate, setBaseDate] = useState('2026-12-22');
  const [planWos, setPlanWos] = useState<PlanWo[]>([]);
  const [planNo, setPlanNo] = useState('');
  const [draft, setDraft] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [tab, setTab] = useState<'wos' | 'draft'>('wos');
  const [regOpen, setRegOpen] = useState(false);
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
      setPlanNo(plan?.planNo || '');
      setDraft((plan?.items || []).map((it) => ({ ...it, planStatus: '草稿' })));
    } catch {
      message.error('排产数据加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/bootstrap').then((b: any) => {
      const d = b?.today || '2026-12-22';
      setBaseDate(d);
      setDate(d);
      load(d);
    }).catch(() => load(date));
  }, []);

  const draftWoSet = useMemo(() => new Set(draft.map((d) => d.woNo).filter(Boolean)), [draft]);
  const filteredWos = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return planWos;
    return planWos.filter((w) => `${w.planWoNo} ${w.name} ${w.customer} ${w.material} ${w.mold}`.toLowerCase().includes(kw));
  }, [planWos, keyword]);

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
    if (navigator.vibrate) navigator.vibrate(15);
  };

  const patchItem = (rowId: string, patch: Partial<PlanItem>) => {
    setDraft((prev) => prev.map((it) => (it.rowId === rowId ? { ...it, ...patch } : it)));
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
    message.success(`已登记 ${statusMachine} 状态：${statusState}`);
  };

  const publish = async () => {
    if (!draft.length) return message.warning('请先加入计划明细');
    const bad = draft.find((it) => !it.machine || it.machine === '未分配');
    if (bad) return message.warning(`「${bad.name || '机台状态'}」尚未分配机台`);
    const noState = draft.find((it) => !it.machineState);
    if (noState) return message.warning(`「${noState.name || '机台状态'}」缺少机台状态`);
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

  return (
    <div className="m-page">
      <div className="m-page-head">
        <div>
          <h1>排产编制</h1>
          <p>{planNo ? `基于已发布计划 ${planNo} 修改` : '编排、调整待发布的生产计划'}</p>
        </div>
        <button type="button" className="m-icon-btn" onClick={() => load()}><ReloadOutlined /></button>
      </div>

      <div className="m-planning-date">
        <div className="m-date-picker-wrap compact">
          <CalendarOutlined />
          <DatePicker
            value={dayjs(date)}
            allowClear={false}
            format="YYYY/MM/DD"
            variant="borderless"
            inputReadOnly
            onChange={(d) => d && switchDate(d.format('YYYY-MM-DD'))}
          />
        </div>
        <div className="m-quick-dates">
          {quickDates.map((q) => (
            <button
              key={q.value}
              type="button"
              className={`m-quick-date ${date === q.value ? 'active' : ''}`}
              onClick={() => switchDate(q.value)}
            >
              {q.label} {dayjs(q.value).format('M/D')}
            </button>
          ))}
        </div>
      </div>

      <div className="m-planning-stats">
        <span>工单 <b>{workOrderCount}</b> 项</span>
        <span>计划合计 <b>{totalQty.toLocaleString()}</b> 件</span>
        <span>机台 <b>{machineCount}</b> 台</span>
      </div>

      <div className="m-seg">
        <button type="button" className={tab === 'wos' ? 'active' : ''} onClick={() => setTab('wos')}>
          可用工单 <em>{filteredWos.length}</em>
        </button>
        <button type="button" className={tab === 'draft' ? 'active' : ''} onClick={() => setTab('draft')}>
          计划草稿 <em>{draft.length}</em>
        </button>
      </div>

      {tab === 'wos' && (
        <Spin spinning={loading}>
          <div className="m-search-row">
            <div className="m-search-input">
              <SearchOutlined />
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索工单号 / 产品 / 客户"
              />
            </div>
            <button type="button" className="m-icon-btn" onClick={syncWos} disabled={syncing}>
              <SyncOutlined spin={syncing} />
            </button>
          </div>
          <div className="m-tip-banner">点击产品名称或「加入草稿」即可加入本日计划</div>
          {filteredWos.length === 0 ? (
            <div className="m-empty">
              <div className="m-empty-icon"><ProjectOutlined /></div>
              <div className="m-empty-title">暂无可用工单</div>
              <div className="m-empty-desc">可点击右上角同步金蝶工单</div>
            </div>
          ) : (
            <div className="m-card-list">
              {filteredWos.map((wo) => {
                const added = draftWoSet.has(wo.planWoNo);
                return (
                  <article className={`m-wo-card ${added ? 'added' : ''}`} key={wo.planWoNo}>
                    <div className="m-wo-top">
                      <span className="m-wo-no">{wo.planWoNo}</span>
                      <span className="m-qty-pill">{wo.qty} 件</span>
                    </div>
                    <button type="button" className="m-wo-name" onClick={() => addToDraft(wo)}>
                      {wo.name}
                    </button>
                    <div className="m-kv-grid two">
                      <div><span>物料</span><b>{wo.material || '—'}</b></div>
                      <div><span>客户</span><b>{wo.customer || '—'}</b></div>
                      <div><span>开工日期</span><b>{wo.startDate || '—'}</b></div>
                      <div><span>下达日期</span><b>{wo.releaseDate || '—'}</b></div>
                    </div>
                    <button
                      type="button"
                      className={`m-add-btn ${added ? 'done' : ''}`}
                      disabled={added}
                      onClick={() => addToDraft(wo)}
                    >
                      <PlusOutlined /> {added ? '已加入草稿' : '加入草稿'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </Spin>
      )}

      {tab === 'draft' && (
        <div className="m-draft-tab">
          <div className="m-reg-card">
            <button type="button" className="m-reg-head" onClick={() => setRegOpen((v) => !v)}>
              <div>
                <b>机台号与状态登记</b>
                <span>不关联工单的机台状态（修模、换模等）</span>
              </div>
              <DownOutlined className={regOpen ? 'open' : ''} />
            </button>
            {regOpen && (
              <div className="m-reg-body">
                <div className="m-reg-grid">
                  <label>
                    <span>机台</span>
                    <Select style={{ width: '100%' }} value={statusMachine} options={MACHINES.map((m) => ({ label: m, value: m }))} onChange={setStatusMachine} />
                  </label>
                  <label>
                    <span>状态</span>
                    <Select style={{ width: '100%' }} value={statusState} options={STATES.map((s) => ({ label: s, value: s }))} onChange={setStatusState} />
                  </label>
                </div>
                <Input
                  value={statusRemark}
                  placeholder="备注（选填，如：下午修模 2h）"
                  onChange={(e) => setStatusRemark(e.target.value)}
                  onPressEnter={registerMachineStatus}
                />
                <button type="button" className="m-primary-btn full" onClick={registerMachineStatus}>
                  <PlusOutlined /> 登记到草稿
                </button>
              </div>
            )}
          </div>

          {draft.length === 0 ? (
            <div className="m-empty">
              <div className="m-empty-icon"><ProjectOutlined /></div>
              <div className="m-empty-title">当前日期暂未添加计划项</div>
              <div className="m-empty-desc">
                在「可用工单」中点击品名或加入草稿；<br />
                也可先登记机台状态，或切换其他日期。
              </div>
            </div>
          ) : (
            <>
              <div className="m-card-list">
                {draft.map((it) => (
                  <article className={`m-draft-card ${!it.woNo ? 'status' : ''}`} key={it.rowId}>
                    <div className="m-draft-top">
                      <div className="m-machine-badge">{it.machine === '未分配' ? '待分配' : it.machine}</div>
                      <div className="m-draft-title">
                        <b>{it.woNo ? (it.name || it.woNo) : '机台状态登记'}</b>
                        <span>{it.woNo || '不关联工单 · 仅登记状态'}</span>
                      </div>
                      <button type="button" className="m-icon-btn danger" onClick={() => setDraft((prev) => prev.filter((x) => x.rowId !== it.rowId))}>
                        <DeleteOutlined />
                      </button>
                    </div>

                    <div className="m-draft-controls">
                      <label>
                        <span>机台</span>
                        <Select
                          value={it.machine}
                          status={!it.machine || it.machine === '未分配' ? 'error' : undefined}
                          options={[{ label: '未分配', value: '未分配' }, ...MACHINES.map((m) => ({ label: m, value: m }))]}
                          onChange={(v) => patchItem(it.rowId, { machine: v })}
                        />
                      </label>
                      <label>
                        <span>机台状态</span>
                        <Select
                          value={it.machineState}
                          options={STATES.map((s) => ({ label: s, value: s }))}
                          onChange={(v) => patchItem(it.rowId, { machineState: v })}
                        />
                      </label>
                    </div>

                    {it.woNo && (
                      <div className="m-draft-qty">
                        <div>
                          <span>需求 {it.reqQty}</span>
                          <b>计划数量</b>
                        </div>
                        <InputNumber
                          size="large"
                          min={0}
                          value={it.qty}
                          onChange={(v) => patchItem(it.rowId, { qty: num(v) })}
                        />
                      </div>
                    )}

                    <Input
                      value={it.remark}
                      placeholder={it.woNo ? '计划备注（选填）' : '状态备注（选填）'}
                      onChange={(e) => patchItem(it.rowId, { remark: e.target.value })}
                    />

                    {it.woNo && (
                      <div className="m-draft-meta">
                        {it.material || '—'} · {it.customer || '—'} · 下达 {it.releaseDate || '—'}
                      </div>
                    )}
                  </article>
                ))}
              </div>

              <div className="m-draft-actions">
                <Popconfirm
                  title="重置当前草稿？"
                  description="不影响已发布计划"
                  onConfirm={() => { setDraft([]); message.success('草稿已重置'); }}
                >
                  <button type="button" className="m-soft-btn">重置草稿</button>
                </Popconfirm>
                <button type="button" className="m-primary-btn" disabled={publishing} onClick={publish}>
                  <SendOutlined /> {publishing ? '发布中…' : '发布计划'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}