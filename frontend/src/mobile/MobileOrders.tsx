import React, { useEffect, useMemo, useState } from 'react';
import { Spin, Input, Select, InputNumber, Modal, message, Popconfirm } from 'antd';
import {
  SyncOutlined, ReloadOutlined, SearchOutlined, PlayCircleOutlined,
  CheckCircleOutlined, DeleteOutlined, PlusOutlined, ProfileOutlined,
} from '@ant-design/icons';
import { api } from '../api/client';
import { useNavigate } from 'react-router-dom';
import type { WorkOrder } from '../types';
import { num } from '../utils/format';

const STATUS_FILTERS = ['全部', '待开工', '生产中', '已完工'];
const ORDER_TYPES = ['全部', '工单', '桶单'] as const;
const isBucketOrder = (row: WorkOrder) => String(row.name || '').includes('桶');

export default function MobileOrders() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('全部');
  const [orderType, setOrderType] = useState<(typeof ORDER_TYPES)[number]>('全部');
  const [keyword, setKeyword] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ orderNo: '', name: '', customer: '', reqQty: 500, status: '待开工', remark: '', planRemark: '' });

  const load = async (status = statusFilter, kw = keyword) => {
    setLoading(true);
    try {
      const all: WorkOrder[] = [];
      let page = 1;
      while (true) {
        const res = await api.get<any>('/work-orders', {
          params: {
            size: 500,
            page,
            status: status === '全部' ? undefined : status,
            keyword: kw || undefined,
          },
        });
        const records = res?.records || [];
        all.push(...records);
        if (!records.length || all.length >= Number(res?.total || 0)) break;
        page++;
      }
      setRows(all);
    } catch {
      message.error('工单加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const filteredRows = useMemo(() => rows.filter((r) => {
    if (orderType === '全部') return true;
    return orderType === '桶单' ? isBucketOrder(r) : !isBucketOrder(r);
  }), [rows, orderType]);

  const counts = useMemo(() => ({
    waiting: filteredRows.filter((r) => r.status === '待开工').length,
    producing: filteredRows.filter((r) => r.status === '生产中').length,
    finished: filteredRows.filter((r) => r.status === '已完工').length,
  }), [filteredRows]);

  const startOrder = async (row: WorkOrder) => {
    navigate(`/worklogs?woNo=${encodeURIComponent(row.orderNo)}`);
  };

  const finishOrder = async (row: WorkOrder) => {
    await api.post(`/work-orders/${row.id}/finish`, { doneQty: row.reqQty });
    message.success(`${row.orderNo} 已完工`);
    await load();
  };

  const removeOrder = async (row: WorkOrder) => {
    await api.delete(`/work-orders/${row.id}`);
    message.success('工单已删除');
    await load();
  };

  const syncOrders = async () => {
    setSyncing(true);
    try {
      const res = await api.post<any>('/kingdee/work-orders/sync', {}, { timeout: 300000 });
      message.success(`工单同步完成，共 ${res?.totalCount ?? 0} 条`);
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const createOrder = async () => {
    if (!form.orderNo.trim()) return message.warning('请输入工单号');
    if (!form.name.trim()) return message.warning('请输入产品名称');
    setSaving(true);
    try {
      await api.post('/work-orders', {
        orderNo: form.orderNo.trim(),
        name: form.name.trim(),
        customer: form.customer.trim() || undefined,
        reqQty: num(form.reqQty),
        status: form.status,
        doneQty: 0,
        remark: form.remark.trim() || undefined,
        planRemark: form.planRemark.trim() || undefined,
      });
      message.success('工单创建成功');
      setCreateOpen(false);
      setForm({ orderNo: '', name: '', customer: '', reqQty: 500, status: '待开工', remark: '', planRemark: '' });
      await load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="m-page">
      <div className="m-page-head">
        <div>
          <h1>工单管理</h1>
          <p>待开工 {counts.waiting} · 生产中 {counts.producing} · 已完工 {counts.finished}</p>
        </div>
        <button type="button" className="m-icon-btn" onClick={() => load()}><ReloadOutlined /></button>
      </div>

      <div className="m-search-row">
        <div className="m-search-input">
          <SearchOutlined />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') load(statusFilter, keyword); }}
            placeholder="搜索工单号 / 产品 / 客户"
          />
        </div>
        <button type="button" className="m-icon-btn" onClick={() => load(statusFilter, keyword)}>
          <SearchOutlined />
        </button>
      </div>

      <div className="m-pill-filter">
        {ORDER_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            className={orderType === t ? 'active' : ''}
            onClick={() => setOrderType(t)}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="m-pill-filter">
        {STATUS_FILTERS.map((s) => (
          <button
            key={s}
            type="button"
            className={statusFilter === s ? 'active' : ''}
            onClick={() => { setStatusFilter(s); load(s, keyword); }}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="m-toolbar-row">
        <button type="button" className="m-primary-btn" onClick={() => setCreateOpen(true)}>
          <PlusOutlined /> 新建工单
        </button>
        <button type="button" className="m-soft-btn" disabled={syncing} onClick={syncOrders}>
          <SyncOutlined spin={syncing} /> 同步工单
        </button>
      </div>

      <Spin spinning={loading}>
        {filteredRows.length === 0 ? (
          <div className="m-empty">
            <div className="m-empty-icon"><ProfileOutlined /></div>
            <div className="m-empty-title">暂无工单</div>
            <div className="m-empty-desc">可以同步金蝶工单或手动新建</div>
          </div>
        ) : (
          <div className="m-card-list">
            {filteredRows.map((row) => {
              const pct = row.reqQty > 0 ? Math.min(100, Math.round((num(row.doneQty) / num(row.reqQty)) * 100)) : 0;
              return (
                <article className="m-order-card" key={row.id || row.orderNo}>
                  <div className="m-order-top">
                    <span className="m-wo-no">{row.orderNo}</span>
                    <span className={`m-status-pill ${row.status === '生产中' ? 'blue' : row.status === '已完工' ? 'green' : 'gray'}`}>
                      {row.status}
                    </span>
                  </div>
                  <div className="m-order-name">{row.name}</div>
                  <div className="m-kv-grid two">
                    <div><span>客户</span><b>{row.customer || '—'}</b></div>
                    <div><span>物料</span><b>{row.material || '—'}</b></div>
                    <div><span>实际开工日期</span><b>{row.actualStartDate || '—'}</b></div>
                    <div><span>完工日期</span><b>{row.finishDate || '—'}</b></div>
                  </div>
                  <div className="m-order-progress-top">
                    <span>完成进度</span>
                    <b>{row.doneQty} / {row.reqQty} 件 · {pct}%</b>
                  </div>
                  <div className="m-progress thin"><i style={{ width: `${pct}%` }} /></div>
                  <div className="m-card-actions">
                    {row.status === '待开工' && (
                      <button type="button" className="m-small-btn primary" onClick={() => startOrder(row)}>
                        <PlayCircleOutlined /> 去开工登记
                      </button>
                    )}
                    {row.status === '生产中' && (
                      <button type="button" className="m-small-btn success" onClick={() => finishOrder(row)}>
                        <CheckCircleOutlined /> 标记完工
                      </button>
                    )}
                    <Popconfirm title="确认删除该工单？" onConfirm={() => removeOrder(row)}>
                      <button type="button" className="m-small-btn danger"><DeleteOutlined /> 删除</button>
                    </Popconfirm>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Spin>

      <Modal open={createOpen} title="新建工单" footer={null} onCancel={() => setCreateOpen(false)} centered width="92%">
        <div className="m-form">
          <label>
            <span>工单号</span>
            <Input size="large" value={form.orderNo} placeholder="如 WO-20261224-001" onChange={(e) => setForm({ ...form, orderNo: e.target.value })} />
          </label>
          <label>
            <span>产品名称</span>
            <Input size="large" value={form.name} placeholder="输入产品名称" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            <span>客户</span>
            <Input size="large" value={form.customer} placeholder="客户名称（选填）" onChange={(e) => setForm({ ...form, customer: e.target.value })} />
          </label>
          <div className="m-form-grid-2">
            <label>
              <span>需求数量</span>
              <InputNumber size="large" min={1} style={{ width: '100%' }} value={form.reqQty} onChange={(v) => setForm({ ...form, reqQty: num(v, 500) })} />
            </label>
            <label>
              <span>状态</span>
              <Select
                size="large"
                style={{ width: '100%' }}
                value={form.status}
                options={['待开工', '生产中'].map((s) => ({ label: s, value: s }))}
                onChange={(v) => setForm({ ...form, status: v })}
              />
            </label>
          </div>
          <label>
            <span>备注</span>
            <Input size="large" value={form.remark} placeholder="工单备注（选填）" onChange={(e) => setForm({ ...form, remark: e.target.value })} />
          </label>
          <label>
            <span>计划备注</span>
            <Input size="large" value={form.planRemark} placeholder="如：优先排产 / 等料" onChange={(e) => setForm({ ...form, planRemark: e.target.value })} />
          </label>
          <button type="button" className="m-primary-btn full" disabled={saving} onClick={createOrder}>
            {saving ? '创建中…' : '创建工单'}
          </button>
        </div>
      </Modal>
    </div>
  );
}