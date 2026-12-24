import React, { useEffect, useMemo, useState } from 'react';
import { DatePicker, Spin, Modal, Input, InputNumber, Select, message, Popconfirm } from 'antd';
import {
  LeftOutlined, RightOutlined, ReloadOutlined, DownloadOutlined,
  EditOutlined, HistoryOutlined, RollbackOutlined, CalendarOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { PlanItem, ProductionPlan, QtyChange } from '../types';
import { exportExcel, fmtDateTime, num } from '../utils/format';

const REASONS = ['订单追加', '订单减少', '插单调整', '机台产能调整', '物料异常', '其他'];

export default function MobilePlans() {
  const { hasRole } = useAuth();
  const canEdit = hasRole('SUPERVISOR', 'ADMIN');
  const [date, setDate] = useState('2026-12-22');
  const [today, setToday] = useState('2026-12-22');
  const [plan, setPlan] = useState<ProductionPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [currentItem, setCurrentItem] = useState<PlanItem | null>(null);
  const [delta, setDelta] = useState<number>(0);
  const [reason, setReason] = useState('订单追加');
  const [remark, setRemark] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRows, setHistoryRows] = useState<QtyChange[]>([]);
  const [historyTitle, setHistoryTitle] = useState('');

  const load = async (d = date) => {
    setLoading(true);
    try {
      const data = await api.get<ProductionPlan>('/production-plans', { params: { date: d } });
      setPlan(data);
    } catch {
      message.error('计划加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/bootstrap').then((b: any) => {
      const d = b?.today || '2026-12-22';
      setToday(d);
      setDate(d);
      load(d);
    }).catch(() => load(date));
  }, []);

  const items = plan?.items || [];
  const stats = useMemo(() => {
    const req = items.reduce((s, i) => s + num(i.reqQty), 0);
    const qty = items.reduce((s, i) => s + num(i.qty), 0);
    const changed = items.filter((i) => num(i.qty) !== num(i.reqQty)).length;
    return { req, qty, changed, machines: new Set(items.map((i) => i.machine).filter((m) => m && m !== '未分配')).size };
  }, [items]);

  const switchDate = (d: string) => {
    setDate(d);
    load(d);
  };

  const openChange = (item: PlanItem) => {
    setCurrentItem(item);
    setDelta(num(item.qty) - num(item.reqQty));
    setReason('订单追加');
    setRemark('');
    setChangeOpen(true);
  };

  const submitChange = async () => {
    if (!currentItem) return;
    if (!delta) return message.warning('请输入非 0 的变更数量');
    if (num(currentItem.reqQty) + num(delta) < 0) return message.warning('变更后的数量不能小于 0');
    setSubmitting(true);
    try {
      await api.post(`/production-plans/by-date/${date}/items/${currentItem.rowId}/qty-change`, {
        deltaQty: delta,
        reason,
        remark,
      });
      message.success('数量变更已保存并留痕');
      setChangeOpen(false);
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const openHistory = async (item: PlanItem) => {
    setHistoryTitle(`${item.machine} · ${item.name || '机台状态'}`);
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const rows = await api.get<QtyChange[]>(`/production-plans/by-date/${date}/items/${item.rowId}/qty-changes`);
      setHistoryRows(rows || []);
    } finally {
      setHistoryLoading(false);
    }
  };

  const revokeToday = async () => {
    try {
      await api.post('/production-plans/revoke-today', { date });
      message.success('当日计划已撤销');
      await load();
    } catch {
      // ignore
    }
  };

  const doExport = () => {
    if (!items.length) return message.info('当前日期没有可导出的计划明细');
    exportExcel(items.map((i) => ({
      机台: i.machine,
      机台状态: i.machineState,
      工单号: i.woNo,
      产品名称: i.name,
      原料: i.material,
      规格: i.spec,
      需求数量: i.reqQty,
      当前数量: i.qty,
      变更数量: num(i.qty) - num(i.reqQty),
      开工日期: i.startDate,
      下达日期: i.releaseDate,
      客户: i.customer,
      销售: i.sales,
      备注: i.remark,
    })), `生产计划-${date}`, '生产计划');
  };

  return (
    <div className="m-page">
      <div className="m-page-head">
        <div>
          <h1>生产计划</h1>
          <p>{plan?.planNo ? `计划单 ${plan.planNo}` : '选择日期查看已发布计划'}</p>
        </div>
        <button type="button" className="m-icon-btn" onClick={() => load()}><ReloadOutlined /></button>
      </div>

      <div className="m-date-row">
        <button type="button" className="m-date-arrow" onClick={() => switchDate(dayjs(date).subtract(1, 'day').format('YYYY-MM-DD'))}>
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
            onChange={(d) => d && switchDate(d.format('YYYY-MM-DD'))}
          />
        </div>
        <button type="button" className="m-date-arrow" onClick={() => switchDate(dayjs(date).add(1, 'day').format('YYYY-MM-DD'))}>
          <RightOutlined />
        </button>
      </div>

      {date !== today && (
        <button type="button" className="m-today-chip" onClick={() => switchDate(today)}>回到今天 {today.slice(5)}</button>
      )}

      <div className="m-stat-row">
        <div className="m-stat-box">
          <span>计划条数</span>
          <b>{items.length}</b>
        </div>
        <div className="m-stat-box">
          <span>需求合计</span>
          <b>{stats.req.toLocaleString()}</b>
        </div>
        <div className="m-stat-box accent">
          <span>当前合计</span>
          <b>{stats.qty.toLocaleString()}</b>
        </div>
        <div className="m-stat-box">
          <span>变更 / 机台</span>
          <b>{stats.changed} / {stats.machines}</b>
        </div>
      </div>

      <div className="m-toolbar-row">
        <button type="button" className="m-soft-btn" onClick={doExport}><DownloadOutlined /> 导出计划</button>
        {canEdit && items.length > 0 && (
          <Popconfirm title="撤销当日已发布计划？" onConfirm={revokeToday}>
            <button type="button" className="m-soft-btn danger"><RollbackOutlined /> 撤销当日计划</button>
          </Popconfirm>
        )}
      </div>

      <Spin spinning={loading}>
        {!plan || items.length === 0 ? (
          <div className="m-empty">
            <div className="m-empty-icon"><CalendarOutlined /></div>
            <div className="m-empty-title">当日暂无生产计划</div>
            <div className="m-empty-desc">{canEdit ? '可以切换日期，或去排产编制定向发布计划' : '计划发布后会显示在这里'}</div>
          </div>
        ) : (
          <div className="m-card-list">
            {items.map((it) => {
              const req = num(it.reqQty);
              const qty = num(it.qty);
              const diff = qty - req;
              return (
                <article className={`m-plan-card ${!it.woNo ? 'status-card' : ''}`} key={it.rowId}>
                  <div className="m-plan-card-top">
                    <div className="m-machine-badge">{it.machine}</div>
                    <div className="m-plan-card-title">
                      <b>{it.woNo ? (it.name || it.woNo) : '机台状态登记'}</b>
                      <span>{it.woNo || '不关联工单'}</span>
                    </div>
                    <span className="m-state-tag">{it.machineState || '—'}</span>
                  </div>
                  {it.woNo && (
                    <>
                      <div className="m-kv-grid">
                        <div><span>物料</span><b>{it.material || '—'}</b></div>
                        <div><span>客户</span><b>{it.customer || '—'}</b></div>
                        <div><span>开工日期</span><b>{it.startDate || '—'}</b></div>
                        <div><span>下达日期</span><b>{it.releaseDate || '—'}</b></div>
                      </div>
                      <div className="m-qty-compare">
                        <div>
                          <span>需求数量</span>
                          <b>{req}</b>
                        </div>
                        <div>
                          <span>当前计划</span>
                          <b className={diff !== 0 ? 'changed' : ''}>{qty}</b>
                        </div>
                        <div>
                          <span>变更差额</span>
                          <b className={diff > 0 ? 'plus' : diff < 0 ? 'minus' : ''}>{diff > 0 ? `+${diff}` : diff}</b>
                        </div>
                      </div>
                    </>
                  )}
                  {(it.remark || it.customer) && it.woNo && (
                    <div className="m-card-note">计划备注：{it.remark || '无'}</div>
                  )}
                  {it.woNo && (
                    <div className="m-card-actions">
                      {canEdit ? (
                        <button type="button" className="m-small-btn primary" onClick={() => openChange(it)}>
                          <EditOutlined /> 调整数量
                        </button>
                      ) : (
                        <span className="m-readonly-hint">只读查看</span>
                      )}
                      <button type="button" className="m-small-btn" onClick={() => openHistory(it)}>
                        <HistoryOutlined /> 变更历史
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </Spin>

      <Modal
        open={changeOpen}
        title={currentItem ? `调整计划数量 · ${currentItem.name || currentItem.woNo}` : '调整计划数量'}
        onCancel={() => setChangeOpen(false)}
        footer={null}
        centered
        width="92%"
      >
        {currentItem && (
          <div className="m-form">
            <div className="m-form-summary">
              <span>{currentItem.machine} · {currentItem.woNo}</span>
              <b>需求 {currentItem.reqQty} → 当前 {currentItem.qty}</b>
            </div>
            <label>
              <span>变更后数量</span>
              <InputNumber
                size="large"
                min={0}
                style={{ width: '100%' }}
                value={num(currentItem.qty) + num(delta)}
                onChange={(v) => setDelta(num(v) - num(currentItem.qty))}
              />
            </label>
            <label>
              <span>变更原因</span>
              <Select
                size="large"
                style={{ width: '100%' }}
                value={reason}
                options={REASONS.map((r) => ({ label: r, value: r }))}
                onChange={setReason}
              />
            </label>
            <label>
              <span>备注说明</span>
              <Input.TextArea
                rows={3}
                placeholder="填写变更说明（选填）"
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
              />
            </label>
            <div className="m-form-preview">
              本次变更：<b className={delta > 0 ? 'plus' : delta < 0 ? 'minus' : ''}>{delta > 0 ? `+${delta}` : delta}</b>
            </div>
            <button type="button" className="m-primary-btn full" disabled={submitting} onClick={submitChange}>
              {submitting ? '保存中…' : '保存变更'}
            </button>
          </div>
        )}
      </Modal>

      <Modal
        open={historyOpen}
        title={`变更历史 · ${historyTitle}`}
        onCancel={() => setHistoryOpen(false)}
        footer={null}
        centered
        width="92%"
      >
        <Spin spinning={historyLoading}>
          {historyRows.length === 0 ? (
            <div className="m-empty small">
              <div className="m-empty-title">暂无变更记录</div>
            </div>
          ) : (
            <div className="m-history-list">
              {historyRows.map((h) => (
                <div className="m-history-item" key={h.id}>
                  <div className="m-history-top">
                    <b className={h.deltaQty > 0 ? 'plus' : 'minus'}>{h.deltaQty > 0 ? `+${h.deltaQty}` : h.deltaQty}</b>
                    <span>{h.reason || '未填写原因'}</span>
                  </div>
                  <div className="m-history-sub">
                    {h.beforeQty} → {h.afterQty} · {h.changedBy || '—'} · {fmtDateTime(h.changedAt)}
                  </div>
                  {h.remark && <div className="m-history-note">{h.remark}</div>}
                </div>
              ))}
            </div>
          )}
        </Spin>
      </Modal>
    </div>
  );
}