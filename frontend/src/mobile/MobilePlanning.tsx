import { beijingToday } from '../beijingDate';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Spin, message } from 'antd';
import {
  LeftOutlined, RightOutlined, CloseOutlined, DeleteOutlined, PlusOutlined,
  MinusOutlined, InboxOutlined, ProjectOutlined, CheckOutlined, WarningOutlined, SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { PlanItem, PlanWo, ProductionPlan } from '../types';
import { num } from '../utils/format';
import { clearRevokedDraft, readRevokedDraft } from '../utils/revokedDraft';
import { MACHINES } from '../utils/machines';

const STATES = ['生产', '流水线', '待调机', '待换模', '待换状态', '待计划', '待人', '修模', '修模堵孔飞边', '修模前膜热流道'];
const STATUS_CLASS: Record<string, string> = {
  '生产': 'st-green', '流水线': 'st-blue', '待调机': 'st-amber', '待换模': 'st-orange',
  '待换状态': 'st-violet', '待计划': 'st-gray', '待人': 'st-amber', '修模': 'st-red',
  '修模堵孔飞边': 'st-red', '修模前膜热流道': 'st-red',
};
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const newRowId = () => `pi_${Date.now().toString(36)}${Math.floor(Math.random() * 10000)}`;
// 同一金蝶工单号在注塑车间有多条注塑件工单，用工单行 id（或 工单号+物料+名称）区分每一行
const woRowKey = (w: PlanWo) => (w.id != null ? `pwo_${w.id}` : `${w.planWoNo}__${w.material || ''}__${w.name || ''}`);
const draftKeyOf = (d: { woId?: string; woNo?: string; material?: string; name?: string }) =>
  d.woId && d.woId.startsWith('pwo_') ? d.woId : `${d.woNo || ''}__${d.material || ''}__${d.name || ''}`;

export default function MobilePlanning() {
  const navigate = useNavigate();
  const location = useLocation();
  const [date, setDate] = useState(beijingToday());
  const [baseDate, setBaseDate] = useState(beijingToday());
  const [planWos, setPlanWos] = useState<PlanWo[]>([]);
  const [planNo, setPlanNo] = useState('');
  const [revokedNo, setRevokedNo] = useState('');
  const [draft, setDraft] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [detailWo, setDetailWo] = useState<PlanWo | null>(null);
  const [statusMachine, setStatusMachine] = useState('');
  const [statusState, setStatusState] = useState('待调机');
  const [statusRemark, setStatusRemark] = useState('');
  const [freshRowId, setFreshRowId] = useState('');
  const [woKeyword, setWoKeyword] = useState('');
  const [woStatusFilter, setWoStatusFilter] = useState<'all' | '待生产' | '生产中'>('all');
  const [woVisibleCount, setWoVisibleCount] = useState(50);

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
        setDraft(publishedItems.map((it) => ({ ...it, remark: it.remark || '', planStatus: '草稿' })));
      } else {
        const revoked = readRevokedDraft(d);
        if (revoked && revoked.items.length > 0) {
          setPlanNo('');
          setRevokedNo(revoked.planNo || '');
          setDraft(revoked.items.map((it) => ({ ...it, remark: it.remark || '', planStatus: '草稿' })));
        } else {
          setPlanNo('');
          setRevokedNo('');
          setDraft([]);
        }
      }
    } catch {
      message.error('排产数据加载失败');
    } finally {
      setLoading(false);
    }
  };

  const dateRef = useRef(date);
  useEffect(() => { dateRef.current = date; }, [date]);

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
    const onRefresh = () => { load(dateRef.current); };
    window.addEventListener('zhisu:refresh', onRefresh);
    return () => window.removeEventListener('zhisu:refresh', onRefresh);
  }, []);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('zhisu:draft-count', { detail: draft.length }));
  }, [draft.length]);

  useEffect(() => {
    if (!sheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [sheetOpen]);

  const draftWoSet = useMemo(() => new Set(draft.filter((d) => d.woNo).map((d) => draftKeyOf(d))), [draft]);
  const isWoAdded = (w: PlanWo) => draftWoSet.has(woRowKey(w)) || draftWoSet.has(`${w.planWoNo}__${w.material || ''}__${w.name || ''}`);
  const filteredWos = useMemo(() => {
    const kw = woKeyword.trim().toLowerCase();
    return planWos.filter((wo) => {
      const okStatus = woStatusFilter === 'all'
        || (woStatusFilter === '待生产' ? ['待开工', '待生产'].includes(wo.finished || '') : wo.finished === woStatusFilter);
      if (!okStatus) return false;
      if (!kw) return true;
      return [wo.planWoNo, wo.name, wo.customer, wo.spec, wo.material]
        .some((v) => String(v || '').toLowerCase().includes(kw));
    });
  }, [planWos, woKeyword, woStatusFilter]);
  const visibleWos = useMemo(() => filteredWos.slice(0, woVisibleCount), [filteredWos, woVisibleCount]);
  useEffect(() => { setWoVisibleCount(50); }, [woKeyword, woStatusFilter, date]);
  const pendingWoCount = useMemo(() => planWos.filter((w) => ['待开工', '待生产'].includes(w.finished || '')).length, [planWos]);
  const producingWoCount = useMemo(() => planWos.filter((w) => w.finished === '生产中').length, [planWos]);
  const woRows = useMemo(() => draft.filter((it) => !!it.woNo), [draft]);
  const machineRows = useMemo(() => draft.filter((it) => !it.woNo), [draft]);
  const totalQty = useMemo(() => woRows.reduce((s, it) => s + num(it.qty), 0), [woRows]);
  const assignedCount = useMemo(
    () => new Set(woRows.map((it) => it.machine).filter((m) => m && m !== '未分配')).size,
    [woRows],
  );

  const machineOptions = useMemo(() => {
    const extra = Array.from(new Set([
      ...machineRows.map((m) => m.machine),
      ...woRows.map((m) => m.machine),
    ].filter((m) => m && m !== '未分配')));
    return [...MACHINES, ...extra.filter((m) => !MACHINES.includes(m))];
  }, [machineRows, woRows]);

  const isToday = date === baseDate;
  const dateObj = dayjs(date);
  const dateLabel = isToday ? '今天' : WEEK[dateObj.day()];

  const switchDate = (d: string) => {
    setDate(d);
    setSheetOpen(false);
    load(d);
  };

  const flyToDraft = (sourceEl: HTMLElement | null, label: string) => {
    if (!sourceEl) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const src = sourceEl.getBoundingClientRect();
    const fab = document.getElementById('m-draft-fab');
    const dst = fab?.getBoundingClientRect();
    const endX = dst ? dst.left + dst.width / 2 : window.innerWidth / 2;
    const endY = dst ? dst.top + dst.height / 2 : window.innerHeight - 80;
    const ghost = document.createElement('div');
    ghost.className = 'm-fly-ghost';
    ghost.textContent = label || '加入计划';
    const ghostW = Math.max(84, Math.min(168, src.width));
    ghost.style.cssText = `position:fixed;left:${src.left}px;top:${src.top}px;width:${ghostW}px;height:34px;display:flex;align-items:center;justify-content:center;padding:0 11px;border-radius:12px;background:linear-gradient(150deg,#345b9c,#22406f);border:1px solid rgba(230,196,140,.65);color:#fff;font-size:12.5px;font-weight:700;letter-spacing:.2px;z-index:9999;pointer-events:none;box-shadow:0 10px 24px rgba(34,64,111,.38);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
    document.body.appendChild(ghost);
    const dx = endX - src.left - ghostW / 2;
    const dy = endY - src.top - 17;
    const anim = ghost.animate(
      [
        { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1, offset: 0 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.42 - 52}px) scale(.74) rotate(-5deg)`, opacity: 0.96, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) scale(.12) rotate(0deg)`, opacity: 0 },
      ],
      { duration: 760, easing: 'cubic-bezier(.22,.78,.26,1)' },
    );
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      ghost.remove();
      const target = document.getElementById('m-draft-fab');
      if (target) {
        target.classList.remove('bump');
        void target.offsetWidth;
        target.classList.add('bump');
        window.setTimeout(() => target.classList.remove('bump'), 460);
      }
    };
    anim.onfinish = finish;
    window.setTimeout(finish, 820);
  };

  const addToDraft = (wo: PlanWo, sourceEl?: HTMLElement | null) => {
    if (isWoAdded(wo)) {
      message.info('该工单已在编制计划中');
      return;
    }
    const item: PlanItem = {
      rowId: newRowId(),
      woId: woRowKey(wo),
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
      remark: '',
      planStatus: '草稿',
    };
    setDraft((prev) => [...prev, item]);
    flyToDraft(sourceEl || null, wo.name);
    setFreshRowId(item.rowId);
    window.setTimeout(() => setFreshRowId((cur) => cur === item.rowId ? '' : cur), 1200);
    message.success({ content: `已加入编制计划：${wo.name}`, duration: 1.2 });
    if (navigator.vibrate) navigator.vibrate(15);
  };

  const removeWo = (wo: PlanWo) => {
    const key = woRowKey(wo);
    const next = draft.filter((it) => !(it.woId === key || draftKeyOf(it) === key
      || (it.woNo === wo.planWoNo && it.name === wo.name && it.material === wo.material)));
    setDraft(next);
    if (!next.length) { clearRevokedDraft(date); setRevokedNo(''); }
    message.info('已移出编制计划');
  };

  const patchItem = (rowId: string, patch: Partial<PlanItem>) => {
    setDraft((prev) => prev.map((it) => (it.rowId === rowId ? { ...it, ...patch } : it)));
  };

  const removeRow = (rowId: string) => {
    const next = draft.filter((it) => it.rowId !== rowId);
    setDraft(next);
    if (!next.length) { clearRevokedDraft(date); setRevokedNo(''); }
  };

  const registerMachineStatus = () => {
    const m = statusMachine.trim();
    if (!m) return message.warning('请填写机台号');
    if (!statusState) return message.warning('请选择机台状态');
    const item: PlanItem = {
      rowId: newRowId(),
      woId: '',
      woNo: '',
      machine: m,
      machineState: statusState,
      name: '',
      material: '',
      qty: 0,
      reqQty: 0,
      planDate: date,
      remark: statusRemark.trim(),
      planStatus: '草稿',
    };
    setDraft((prev) => [...prev, item]);
    setStatusRemark('');
    message.success(`已登记 ${m} · ${statusState}`);
  };

  const publish = async () => {
    if (!draft.length) return message.warning('请先加入计划明细');
    const bad = draft.find((it) => !it.machine || it.machine === '未分配');
    if (bad) return message.warning(`「${bad.name || '机台状态'}」尚未分配机台`);
    const noState = draft.find((it) => !it.machineState);
    if (noState) return message.warning(`「${noState.name || '机台状态'}」缺少机台状态`);
    const badQty = draft.find((it) => it.woNo && num(it.qty) <= 0);
    if (badQty) return message.warning(`「${badQty.name || badQty.woNo}」计划数量需大于 0`);
    setPublishing(true);
    try {
      const res = await api.post<ProductionPlan>('/production-plans/publish', { planDate: date, items: draft });
      clearRevokedDraft(date);
      setRevokedNo('');
      message.success(`生产计划发布成功：${res?.planNo || ''}`);
      setSheetOpen(false);
      dispatchDraftCount(0);
      navigate('/plans');
    } catch {
      // 拦截器提示
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="m-page m-planning-page">
      <div className="m-datebar">
        <button type="button" className="m-date-arrow" aria-label="前一天" onClick={() => switchDate(dateObj.subtract(1, 'day').format('YYYY-MM-DD'))}>
          <LeftOutlined />
        </button>
        <div className="m-date-main">
          <div className="m-date-big">{dateObj.format('MM月DD日')}</div>
          <div className="m-date-sub">{isToday ? `${WEEK[dateObj.day()]} · 排产编制` : `排产编制 · ${WEEK[dateObj.day()]}`}</div>
          <input
            type="date"
            className="m-date-native"
            aria-label="选择日期"
            value={date}
            onChange={(e) => e.target.value && switchDate(e.target.value)}
          />
        </div>
        <button type="button" className="m-date-arrow" aria-label="后一天" onClick={() => switchDate(dateObj.add(1, 'day').format('YYYY-MM-DD'))}>
          <RightOutlined />
        </button>
      </div>

      <div className="m-reg-card">
        <div className="m-reg-title">
          <div>
            <b>机台号与状态登记</b>
            <span>不关联工单的机台，也可以在这里登记状态</span>
          </div>
        </div>
        <div className="m-reg-form">
          <div className="m-reg-row">
            <input
              list="m-machine-list"
              placeholder="机台号，如 38#"
              value={statusMachine}
              onChange={(e) => setStatusMachine(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') registerMachineStatus(); }}
            />
            <datalist id="m-machine-list">
              {machineOptions.map((m) => <option value={m} key={m} />)}
            </datalist>
            <select value={statusState} onChange={(e) => setStatusState(e.target.value)} aria-label="机台状态">
              {STATES.map((s) => <option value={s} key={s}>{s}</option>)}
            </select>
          </div>
          <div className="m-reg-row">
            <input
              className="grow"
              placeholder="备注（选填，如：下午修模 2h）"
              value={statusRemark}
              onChange={(e) => setStatusRemark(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') registerMachineStatus(); }}
            />
            <button type="button" className="m-btn primary" onClick={registerMachineStatus}>
              加入
            </button>
          </div>
        </div>
        {machineRows.length > 0 && (
          <div className="m-reg-chips">
            <span className="m-reg-chips-label">已登记机台</span>
            {machineRows.map((m) => (
              <span className="m-reg-chip" key={m.rowId}>
                <b>{m.machine}</b>
                <span className={`st ${STATUS_CLASS[m.machineState] || 'st-gray'}`}>{m.machineState}</span>
                <button type="button" aria-label="移除机台登记" onClick={() => removeRow(m.rowId)}>
                  <CloseOutlined />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <Spin spinning={loading}>
        <div className="m-wo-panel">
          <div className="m-wo-head">
            <div className="m-wo-title">
              <h3>待排工单</h3>
              <span className="m-wo-count">{woKeyword.trim() ? `${filteredWos.length}/${planWos.length}` : planWos.length}</span>
            </div>
            <p>点击工单号看详情 · 点击品名、整行或 + 加入编制计划</p>
            <div className="m-wo-search">
              <SearchOutlined />
              <input
                value={woKeyword}
                onChange={(e) => setWoKeyword(e.target.value)}
                placeholder="搜索工单号 / 品名 / 客户 / 规格"
                aria-label="搜索待排工单"
              />
              {woKeyword && (
                <button type="button" aria-label="清空搜索" onClick={() => setWoKeyword('')}>
                  <CloseOutlined />
                </button>
              )}
            </div>
            <div className="m-wo-status">
              {([
                ['all', `全部 ${planWos.length}`],
                ['待生产', `待生产 ${pendingWoCount}`],
                ['生产中', `生产中 ${producingWoCount}`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={woStatusFilter === key ? 'active' : ''}
                  onClick={() => setWoStatusFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="m-wo-table-head">
            <span>工单号</span>
            <span>品名</span>
            <span>需求</span>
            <span>开工</span>
            <span>下达</span>
            <span />
          </div>
          {planWos.length === 0 ? (
            <div className="m-empty m-empty-ref small">
              <div className="m-empty-icon"><InboxOutlined /></div>
              <p>暂无待排工单</p>
              <p className="m-empty-sub">可点右上角「同步工单」从金蝶同步</p>
            </div>
          ) : filteredWos.length === 0 ? (
            <div className="m-empty m-empty-ref small">
              <div className="m-empty-icon"><SearchOutlined /></div>
              <p>没有匹配的工单</p>
              <p className="m-empty-sub">换个工单号、品名或客户关键词试试</p>
            </div>
          ) : (
            <div className="m-wo-rows">
              {visibleWos.map((wo) => {
                const added = isWoAdded(wo);
                return (
                  <div
                    key={woRowKey(wo)}
                    className={`m-wo-row ${added ? 'added' : ''}`}
                    onClick={(e) => { if (!added) addToDraft(wo, e.currentTarget); }}
                  >
                    <button
                      type="button"
                      className="m-wo-no-btn"
                      onClick={(e) => { e.stopPropagation(); setDetailWo(wo); }}
                    >
                      {wo.planWoNo}
                    </button>
                    <button
                      type="button"
                      className={`m-wo-name-btn ${added ? 'added' : ''}`}
                      title={wo.name}
                      aria-label={`${wo.name || '产品'}，${added ? '已在编制计划中' : '加入编制计划'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        addToDraft(wo, e.currentTarget);
                      }}
                    >
                      {wo.name || '—'}
                    </button>
                    <span className="m-wo-qty">{num(wo.qty).toLocaleString()}</span>
                    <span className="m-wo-date">{wo.startDate ? wo.startDate.slice(5) : '—'}</span>
                    <span className="m-wo-date">{wo.releaseDate ? wo.releaseDate.slice(5) : '—'}</span>
                    <button
                      type="button"
                      className={`m-wo-plus ${added ? 'added' : ''}`}
                      aria-label={added ? `移出 ${wo.planWoNo}` : `加入 ${wo.planWoNo}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (added) removeWo(wo);
                        else addToDraft(wo, e.currentTarget);
                      }}
                    >
                      {added ? <MinusOutlined /> : <PlusOutlined />}
                    </button>
                  </div>
                );
              })}
              {visibleWos.length < filteredWos.length && (
                <button
                  type="button"
                  className="m-wo-more"
                  onClick={() => setWoVisibleCount((v) => v + 50)}
                >
                  加载更多（还有 {filteredWos.length - visibleWos.length} 条）
                </button>
              )}
            </div>
          )}
        </div>
      </Spin>

      <button type="button" id="m-draft-fab" className="m-fab" onClick={() => setSheetOpen(true)}>
        <ProjectOutlined />
        <span>编制计划</span>
        {draft.length > 0 && <i className="m-fab-badge">{draft.length}</i>}
      </button>

      {sheetOpen && <div className="m-sheet-scrim" onClick={() => setSheetOpen(false)} />}
      <section className={`m-plan-panel ${sheetOpen ? 'open' : ''}`} aria-hidden={!sheetOpen}>
        <div className="m-plan-panel-in">
          <div className="m-sheet-handle" />
          <div className="m-panel-head">
            <div>
              <div className="m-panel-title">
                <h3>编制计划</h3>
                <span className="m-count-dot">{draft.length}</span>
              </div>
              <div className="m-panel-sub">
                排产日期 {date} · {isToday ? '今天' : WEEK[dateObj.day()]}
                {planNo ? ` · 基于 ${planNo} 修改` : (revokedNo ? ` · 已撤销 ${revokedNo}` : '')}
              </div>
            </div>
            <div className="m-panel-head-ops">
              <button
                type="button"
                className="m-btn primary"
                disabled={publishing || !draft.length}
                onClick={publish}
              >
                {publishing ? '发布中…' : '发布计划'}
              </button>
              <button type="button" className="m-sheet-close" onClick={() => setSheetOpen(false)} aria-label="关闭">
                <CloseOutlined />
              </button>
            </div>
          </div>

          <div className="m-panel-body">
            {draft.length === 0 ? (
              <div className="m-panel-empty">
                <div className="m-empty-icon"><InboxOutlined /></div>
                <p>编制计划还是空的</p>
                <span>点击待排工单右侧的 + 加入计划，或先登记机台状态</span>
                <button type="button" className="m-btn-line" onClick={() => setSheetOpen(false)}>
                  去选工单
                </button>
              </div>
            ) : (
              <>
                {planNo && (
                  <div className="m-plan-base-tip">
                    <WarningOutlined /> 当前日期已有计划 {planNo}，修改后发布将更新该计划
                  </div>
                )}
                {!planNo && revokedNo && (
                  <div className="m-plan-base-tip revoked">
                    <WarningOutlined /> 已撤销计划 {revokedNo} 的明细已退回草稿，可修改后重新发布（会生成新计划单号）
                  </div>
                )}
                {woRows.map((it, idx) => {
                  const unassigned = !it.machine || it.machine === '未分配';
                  return (
                    <div className={`m-drow ${freshRowId === it.rowId ? 'fresh' : ''}`} key={it.rowId}>
                      <div className="m-drow-top">
                        <span className="m-drow-seq">{idx + 1}</span>
                        <div className="m-drow-info">
                          <b>{it.woNo}</b>
                          <span>{it.name || '未命名产品'}</span>
                        </div>
                        <button type="button" className="m-drow-del" onClick={() => removeRow(it.rowId)} aria-label="删除">
                          <DeleteOutlined />
                        </button>
                      </div>
                      <div className="m-drow-grid">
                        <label>
                          <span>机台号</span>
                          <select
                            value={it.machine || '未分配'}
                            className={unassigned ? 'warn' : ''}
                            onChange={(e) => patchItem(it.rowId, { machine: e.target.value })}
                          >
                            <option value="未分配">未分配</option>
                            {machineOptions.map((m) => <option value={m} key={m}>{m}</option>)}
                          </select>
                        </label>
                        <label>
                          <span>机台状态</span>
                          <select
                            value={it.machineState}
                            onChange={(e) => patchItem(it.rowId, { machineState: e.target.value })}
                          >
                            {STATES.map((s) => <option value={s} key={s}>{s}</option>)}
                          </select>
                        </label>
                        <label>
                          <span>计划数量 <em>需求 {num(it.reqQty).toLocaleString()}</em></span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            value={it.qty}
                            onChange={(e) => patchItem(it.rowId, { qty: num(e.target.value) })}
                          />
                        </label>
                        <label className="full">
                          <span>备注</span>
                          <input
                            value={it.remark || ''}
                            placeholder="选填，如：优先排产 / 等料"
                            onChange={(e) => patchItem(it.rowId, { remark: e.target.value })}
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
                {machineRows.map((it, idx) => (
                  <div className="m-drow machine" key={it.rowId}>
                    <div className="m-drow-top">
                      <span className="m-drow-seq">{woRows.length + idx + 1}</span>
                      <div className="m-drow-info">
                        <b>{it.machine}</b>
                        <span>机台状态登记 · 不关联工单</span>
                      </div>
                      <span className={`st ${STATUS_CLASS[it.machineState] || 'st-gray'}`}>{it.machineState}</span>
                      <button type="button" className="m-drow-del" onClick={() => removeRow(it.rowId)} aria-label="删除">
                        <DeleteOutlined />
                      </button>
                    </div>
                    <div className="m-drow-grid">
                      <label>
                        <span>机台号</span>
                        <select
                          value={it.machine}
                          onChange={(e) => patchItem(it.rowId, { machine: e.target.value })}
                        >
                          {machineOptions.map((m) => <option value={m} key={m}>{m}</option>)}
                        </select>
                      </label>
                      <label>
                        <span>机台状态</span>
                        <select
                          value={it.machineState}
                          onChange={(e) => patchItem(it.rowId, { machineState: e.target.value })}
                        >
                          {STATES.map((s) => <option value={s} key={s}>{s}</option>)}
                        </select>
                      </label>
                      <div className="m-drow-noqty">
                        <span>计划数量</span>
                        <b>不打产品</b>
                      </div>
                      <label className="full">
                        <span>备注</span>
                        <input
                          value={it.remark || ''}
                          placeholder="选填，如：下午修模 2h"
                          onChange={(e) => patchItem(it.rowId, { remark: e.target.value })}
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="m-panel-foot">
            <div className="m-foot-stat"><span>计划数量</span><b>{totalQty.toLocaleString()}</b></div>
            <div className="m-foot-stat"><span>已分配机台</span><b>{assignedCount} 台</b></div>
            <div className="m-foot-stat"><span>机台登记</span><b>{machineRows.length} 条</b></div>
          </div>
        </div>
      </section>

      <Modal
        open={!!detailWo}
        title={null}
        footer={null}
        centered
        width="92%"
        closable={false}
        rootClassName="m-modal"
        onCancel={() => setDetailWo(null)}
      >
        {detailWo && (
          <div className="m-detail">
            <div className="m-detail-head">
              <div>
                <div className="m-detail-kicker">工单详情 · 来源：金蝶云星空</div>
                <div className="m-detail-title">
                  <h3>{detailWo.planWoNo}</h3>
                  {isWoAdded(detailWo)
                    ? <span className="m-chip amber">已加入编制计划</span>
                    : <span className="m-chip blue">待排产</span>}
                </div>
              </div>
              <button type="button" className="m-sheet-close" onClick={() => setDetailWo(null)} aria-label="关闭">
                <CloseOutlined />
              </button>
            </div>
            <div className="m-detail-grid">
              <div className="d-f"><label>品名</label><div className="v">{detailWo.name || '—'}</div></div>
              <div className="d-f"><label>用料</label><div className="v">{detailWo.material || '—'}</div></div>
              <div className="d-f"><label>对应成品（状态）</label><div className="v">{detailWo.finished || '—'}</div></div>
              <div className="d-f"><label>客户料号 / 规格</label><div className="v">{detailWo.spec || '—'}</div></div>
              <div className="d-f"><label>客户</label><div className="v">{detailWo.customer || '—'}</div></div>
              <div className="d-f"><label>销售代表</label><div className="v">{detailWo.sales || '—'}</div></div>
              <div className="d-f"><label>模具号</label><div className="v">{detailWo.mold || '—'}</div></div>
              <div className="d-f"><label>需求数量</label><div className="v qty">{num(detailWo.qty).toLocaleString()}</div></div>
              {detailWo.process && (
                <div className="d-f"><label>工艺要求</label><div className="v">{detailWo.process}</div></div>
              )}
              {detailWo.cavities != null && (
                <div className="d-f"><label>穴数</label><div className="v">{detailWo.cavities}</div></div>
              )}
              <div className="d-f span2">
                <label>备注</label>
                <div className={`v ${detailWo.planRemark ? '' : 'muted'}`}>{detailWo.planRemark || '无'}</div>
              </div>
              <div className="d-f"><label>开工日期</label><div className="v">{detailWo.startDate || '—'}</div></div>
              <div className="d-f"><label>下达日期</label><div className="v">{detailWo.releaseDate || '—'}</div></div>
            </div>
            <div className="m-detail-foot">
              {isWoAdded(detailWo) ? (
                <>
                  <button
                    type="button"
                    className="m-btn-line danger"
                    onClick={() => { removeWo(detailWo); }}
                  >
                    移出编制计划
                  </button>
                  <button
                    type="button"
                    className="m-btn primary"
                    onClick={() => { setDetailWo(null); setSheetOpen(true); }}
                  >
                    查看编制计划
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="m-btn primary full"
                  onClick={(e) => { addToDraft(detailWo, e.currentTarget); setDetailWo(null); }}
                >
                  <PlusOutlined /> 加入编制计划
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function dispatchDraftCount(detail: number) {
  window.dispatchEvent(new CustomEvent('zhisu:draft-count', { detail }));
}