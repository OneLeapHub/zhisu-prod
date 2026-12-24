import React, { useEffect, useMemo, useState } from 'react';
import { DatePicker, Button, Table, Tag, Space, Modal, Form, InputNumber, Input, Select, Drawer, Popconfirm, message, Empty, Spin, Descriptions, Upload, Image as AntImage } from 'antd';
import { EditOutlined, HistoryOutlined, ReloadOutlined, RollbackOutlined, DownloadOutlined, UploadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { PlanItem, PlanWo, ProductionPlan, QtyChange } from '../types';
import { exportExcel, fmtDateTime, num } from '../utils/format';
import { saveRevokedDraft } from '../utils/revokedDraft';
import { fileToCompressedDataUrl } from '../utils/image';

const REASONS = ['订单追加', '订单减少', '插单调整', '机台产能调整', '物料异常', '其他'];

function BasisCell({ record }: { record: QtyChange }) {
  if (record.basisType === '群消息截图') {
    return record.basisImg ? (
      <AntImage src={record.basisImg} width={42} height={30} style={{ objectFit: 'cover', borderRadius: 3, border: '1px solid #e2e8ee' }} />
    ) : <span style={{ color: '#94a3b8' }}>群消息截图</span>;
  }
  if (record.basisType === '通知人') return <span>通知人：{record.basisText || '—'}</span>;
  return <span style={{ color: '#94a3b8' }}>—</span>;
}

export default function PlansPage() {
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  const canEdit = hasRole('SUPERVISOR', 'ADMIN');
  const [date, setDate] = useState('2026-12-22');
  const [plan, setPlan] = useState<ProductionPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [currentItem, setCurrentItem] = useState<PlanItem | null>(null);
  const [delta, setDelta] = useState<number>(0);
  const [reason, setReason] = useState('订单追加');
  const [remark, setRemark] = useState('');
  const [basisType, setBasisType] = useState<'通知人' | '群消息截图'>('通知人');
  const [basisText, setBasisText] = useState('');
  const [basisImg, setBasisImg] = useState('');
  const [basisBusy, setBasisBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRows, setHistoryRows] = useState<QtyChange[]>([]);
  const [historyTitle, setHistoryTitle] = useState('');
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailItem, setDetailItem] = useState<PlanItem | null>(null);
  const [detailWo, setDetailWo] = useState<PlanWo | null>(null);
  const [detailChanges, setDetailChanges] = useState<QtyChange[]>([]);

  const openDetail = async (item: PlanItem) => {
    setDetailItem(item);
    setDetailWo(null);
    setDetailChanges([]);
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const [list, changes] = await Promise.all([
        api.get<PlanWo[]>('/plan-work-orders', { params: { keyword: item.woNo } }).catch(() => [] as PlanWo[]),
        api.get<QtyChange[]>(`/production-plans/by-date/${date}/items/${item.rowId}/qty-changes`).catch(() => [] as QtyChange[]),
      ]);
      setDetailWo((list || []).find((w) => w.planWoNo === item.woNo) || null);
      setDetailChanges([...(changes || [])].sort((a, b) => (a.id || 0) - (b.id || 0)));
    } finally {
      setDetailLoading(false);
    }
  };

  const load = async (d = date) => {
    setLoading(true);
    try {
      const data = await api.get<ProductionPlan>('/production-plans', { params: { date: d } });
      setPlan(data);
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

  const items = plan?.items || [];
  const stats = useMemo(() => {
    const req = items.reduce((s, i) => s + num(i.reqQty), 0);
    const qty = items.reduce((s, i) => s + num(i.qty), 0);
    const changed = items.filter((i) => num(i.qty) !== num(i.reqQty)).length;
    return { req, qty, delta: qty - req, changed };
  }, [items]);

  const openChange = (item: PlanItem) => {
    setCurrentItem(item);
    setDelta(0);
    setReason('订单追加');
    setRemark('');
    setBasisType('通知人');
    setBasisText('');
    setBasisImg('');
    setChangeOpen(true);
  };

  const handleBasisFile = async (file: File) => {
    setBasisBusy(true);
    try {
      const dataUrl = await fileToCompressedDataUrl(file);
      setBasisImg(dataUrl);
    } catch (e: any) {
      message.error(e?.message || '图片处理失败');
    } finally {
      setBasisBusy(false);
    }
  };

  const submitChange = async () => {
    if (!currentItem) return;
    if (!delta) {
      message.warning('请输入非 0 的变更数量');
      return;
    }
    if (num(currentItem.qty) + num(delta) < 0) {
      message.warning('变更后的数量不能小于 0');
      return;
    }
    if (basisType === '通知人' && !basisText.trim()) {
      message.warning('请填写变更依据通知人');
      return;
    }
    if (basisType === '群消息截图' && !basisImg) {
      message.warning('请上传群消息截图');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/production-plans/by-date/${date}/items/${currentItem.rowId}/qty-change`, {
        deltaQty: delta,
        reason,
        remark,
        basisType,
        basisText: basisType === '通知人' ? basisText.trim() : '',
        basisImg: basisType === '群消息截图' ? basisImg : '',
      });
      message.success('数量变更已保存并留痕');
      setChangeOpen(false);
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const openHistory = async (item: PlanItem) => {
    setHistoryTitle(`${item.machine} · ${item.name}（${item.woNo}）变更历史`);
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
    const revokedItems = items.map((it) => ({ ...it, planStatus: '草稿' }));
    const revokedPlanNo = plan?.planNo || '';
    try {
      await api.post('/production-plans/revoke-today', { date });
      saveRevokedDraft(date, revokedPlanNo, revokedItems);
      message.success('当日计划已撤销，已退回排产编制');
      navigate('/planning', { state: { date } });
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
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">生产计划</h1>
          <div className="page-sub">
            {plan?.planNo ? `计划单号 ${plan.planNo} · 发布时间 ${fmtDateTime(plan.publishedAt)} · 发布人 ${plan.createdBy || '—'}` : '当前日期尚未发布生产计划'}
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
          <Button icon={<ReloadOutlined />} onClick={() => load()}>刷新</Button>
          <Button icon={<DownloadOutlined />} onClick={doExport}>导出 Excel</Button>
          {canEdit && items.length > 0 && (
            <Popconfirm title="确认撤销当日生产计划？" description="撤销后统计报表将不再关联该日计划明细" onConfirm={revokeToday}>
              <Button danger icon={<RollbackOutlined />}>撤销当日计划</Button>
            </Popconfirm>
          )}
        </Space>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">排产明细</div>
          <div className="stat-value">{items.length}<span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>条</span></div>
          <div className="stat-hint">状态：{plan?.status || '未发布'}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">需求数量合计</div>
          <div className="stat-value">{stats.req.toLocaleString()}</div>
          <div className="stat-hint">金蝶工单原始需求（固定不变）</div>
        </div>
        <div className="stat-card accent">
          <div className="stat-label">当前生效数量</div>
          <div className="stat-value">{stats.qty.toLocaleString()}</div>
          <div className="stat-hint">= 需求数量 + 变更差额</div>
        </div>
        <div className="stat-card warn">
          <div className="stat-label">已调整明细 / 净变更</div>
          <div className="stat-value">{stats.changed}<span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>条</span></div>
          <div className="stat-hint">净变更差额 {stats.delta > 0 ? '+' : ''}{stats.delta}</div>
        </div>
      </div>

      <div className="panel">
        <Spin spinning={loading}>
          <Table<PlanItem>
            rowKey="rowId"
            size="small"
            pagination={false}
            dataSource={items}
            locale={{ emptyText: <Empty description="当日暂无已发布计划，请到“排产编制”发布" /> }}
            scroll={{ x: 1560 }}
            columns={[
              { title: '机台', dataIndex: 'machine', width: 66, fixed: 'left' },
              { title: '机台状态', dataIndex: 'machineState', width: 88, render: (v) => <Tag color={v === '生产' ? 'green' : v === '待调机' ? 'orange' : 'default'}>{v || '—'}</Tag> },
              {
                title: '工单号', dataIndex: 'woNo', width: 150,
                render: (v: string, r: PlanItem) => (v ? (
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, height: 'auto', fontWeight: 600 }}
                    title="点击查看完整工单信息"
                    onClick={() => openDetail(r)}
                  >
                    {v}
                  </Button>
                ) : <span style={{ color: '#94a3b8' }}>机台登记</span>),
              },
              { title: '产品名称', dataIndex: 'name', width: 170, ellipsis: true },
              { title: '原料', dataIndex: 'material', width: 80 },
              { title: '规格', dataIndex: 'spec', width: 150, ellipsis: true },
              { title: '需求数量', dataIndex: 'reqQty', width: 84, align: 'right' },
              { title: '当前数量', dataIndex: 'qty', width: 84, align: 'right', render: (v) => <b>{v}</b> },
              {
                title: '变更差额', width: 88, align: 'right',
                render: (_: any, r: PlanItem) => {
                  const d = num(r.qty) - num(r.reqQty);
                  if (!d) return <span style={{ color: '#94a3b8' }}>0</span>;
                  return <Tag color={d > 0 ? 'blue' : 'red'} style={{ marginInlineEnd: 0 }}>{d > 0 ? '+' : ''}{d}</Tag>;
                },
              },
              { title: '开工日期', dataIndex: 'startDate', width: 96 },
              { title: '下达日期', dataIndex: 'releaseDate', width: 96 },
              { title: '客户', dataIndex: 'customer', width: 128, ellipsis: true },
              { title: '销售', dataIndex: 'sales', width: 66 },
              { title: '备注', dataIndex: 'remark', width: 170, ellipsis: true },
              {
                title: '操作', width: 148, fixed: 'right',
                render: (_: any, r: PlanItem) => (
                  <Space size={4}>
                    <Button size="small" type="link" icon={<HistoryOutlined />} onClick={() => openHistory(r)}>历史</Button>
                    {canEdit && <Button size="small" type="link" icon={<EditOutlined />} onClick={() => openChange(r)}>改量</Button>}
                  </Space>
                ),
              },
            ]}
          />
        </Spin>
      </div>

      <Modal
        title={`计划数量变更 · ${currentItem?.machine || ''} ${currentItem?.name || ''}`}
        open={changeOpen}
        onCancel={() => setChangeOpen(false)}
        onOk={submitChange}
        confirmLoading={submitting}
        okText="确认变更"
      >
        {currentItem && (
          <div>
            <div style={{ background: '#f5f8fa', border: '1px solid #dbe4ea', borderRadius: 5, padding: '10px 12px', marginBottom: 14, lineHeight: 1.9 }}>
              <div>工单号：<b>{currentItem.woNo}</b>　机台：<b>{currentItem.machine}</b></div>
              <div>需求数量：<b>{currentItem.reqQty}</b>　当前数量：<b>{currentItem.qty}</b></div>
              <div>变更后数量：<b style={{ color: '#c2413b', fontSize: 16 }}>{num(currentItem.qty) + num(delta)}</b></div>
            </div>
            <Form layout="vertical">
              <Form.Item label="变更数量（带正负号，增加填正数，减少填负数）" required>
                <InputNumber style={{ width: '100%' }} value={delta} onChange={(v) => setDelta(num(v))} placeholder="例如 50 或 -30" />
              </Form.Item>
              <Form.Item label="变更原因" required>
                <Select value={reason} onChange={setReason} options={REASONS.map((x) => ({ label: x, value: x }))} />
              </Form.Item>
              <Form.Item
                label={<div className="basis-label"><span>变更依据</span><small>二选一：群消息截图 或 通知人</small></div>}
                required
              >
                <div className="basis-seg">
                  <button type="button" className={basisType === '通知人' ? 'active' : ''} onClick={() => setBasisType('通知人')}>通知人</button>
                  <button type="button" className={basisType === '群消息截图' ? 'active' : ''} onClick={() => setBasisType('群消息截图')}>群消息截图</button>
                </div>
                {basisType === '通知人' ? (
                  <Input
                    value={basisText}
                    onChange={(e) => setBasisText(e.target.value)}
                    placeholder="填写通知人，如：销售 陈立 / 计划 王敏"
                    maxLength={100}
                  />
                ) : (
                  <Upload
                    accept="image/*"
                    showUploadList={false}
                    beforeUpload={(file) => {
                      handleBasisFile(file);
                      return false;
                    }}
                  >
                    {basisImg ? (
                      <div className="basis-upload-preview">
                        <img src={basisImg} alt="群消息截图" />
                        <span>点击重新上传群消息截图</span>
                      </div>
                    ) : (
                      <div className="basis-upload-box">
                        <UploadOutlined />
                        <span>{basisBusy ? '图片处理中…' : '上传群消息截图'}</span>
                      </div>
                    )}
                  </Upload>
                )}
              </Form.Item>
              <Form.Item label="备注">
                <Input.TextArea rows={2} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="补充说明，例如客户加急追加" />
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      <Modal
        open={detailOpen}
        title={`工单详情${detailItem?.woNo ? ` · ${detailItem.woNo}` : ''}`}
        onCancel={() => setDetailOpen(false)}
        footer={<Button onClick={() => setDetailOpen(false)}>关闭</Button>}
        width={780}
        destroyOnClose
      >
        {detailItem && (
          <Spin spinning={detailLoading}>
            <div style={{ maxHeight: '68vh', overflowY: 'auto', paddingRight: 4 }}>
              <div style={{ fontWeight: 700, margin: '2px 0 8px', color: '#1f3a52' }}>工单信息</div>
              <Descriptions bordered size="small" column={2} labelStyle={{ width: 108, whiteSpace: 'nowrap' }}>
                <Descriptions.Item label="工单号">{detailItem.woNo || '—'}</Descriptions.Item>
                <Descriptions.Item label="产品名称">{detailWo?.name || detailItem.name || '—'}</Descriptions.Item>
                <Descriptions.Item label="原料 / 物料">{detailWo?.material || detailItem.material || '—'}</Descriptions.Item>
                <Descriptions.Item label="规格">{detailWo?.spec || detailItem.spec || '—'}</Descriptions.Item>
                <Descriptions.Item label="需求数量">{detailWo?.qty != null ? num(detailWo.qty).toLocaleString() : num(detailItem.reqQty).toLocaleString()}</Descriptions.Item>
                <Descriptions.Item label="完工状态">{detailWo?.finished || detailItem.finishedState || '—'}</Descriptions.Item>
                <Descriptions.Item label="客户">{detailWo?.customer || detailItem.customer || '—'}</Descriptions.Item>
                <Descriptions.Item label="销售代表">{detailWo?.sales || detailItem.sales || '—'}</Descriptions.Item>
                <Descriptions.Item label="模具号">{detailWo?.mold || detailItem.mold || '—'}</Descriptions.Item>
                <Descriptions.Item label="工艺要求">{detailWo?.process || detailItem.process || '—'}</Descriptions.Item>
                <Descriptions.Item label="穴数">{detailWo?.cavities ?? '—'}</Descriptions.Item>
                <Descriptions.Item label="开工日期">{detailWo?.startDate || detailItem.startDate || '—'}</Descriptions.Item>
                <Descriptions.Item label="下达日期">{detailWo?.releaseDate || detailItem.releaseDate || '—'}</Descriptions.Item>
                <Descriptions.Item label="工单备注">{detailWo?.remark || '—'}</Descriptions.Item>
                <Descriptions.Item label="计划备注" span={2}>{detailItem.remark || detailWo?.planRemark || '—'}</Descriptions.Item>
              </Descriptions>

              <div style={{ fontWeight: 700, margin: '16px 0 8px', color: '#1f3a52' }}>当前排产信息</div>
              <Descriptions bordered size="small" column={2} labelStyle={{ width: 108, whiteSpace: 'nowrap' }}>
                <Descriptions.Item label="计划单号">{plan?.planNo || '—'}</Descriptions.Item>
                <Descriptions.Item label="排产日期">{date}</Descriptions.Item>
                <Descriptions.Item label="机台">{detailItem.machine || '—'}</Descriptions.Item>
                <Descriptions.Item label="机台状态">{detailItem.machineState || '—'}</Descriptions.Item>
                <Descriptions.Item label="需求数量">{num(detailItem.reqQty).toLocaleString()}</Descriptions.Item>
                <Descriptions.Item label="当前计划数量"><b>{num(detailItem.qty).toLocaleString()}</b></Descriptions.Item>
                <Descriptions.Item label="变更差额">
                  {num(detailItem.qty) - num(detailItem.reqQty) === 0 ? '0' : (
                    <Tag color={num(detailItem.qty) - num(detailItem.reqQty) > 0 ? 'blue' : 'red'} style={{ marginInlineEnd: 0 }}>
                      {num(detailItem.qty) - num(detailItem.reqQty) > 0 ? '+' : ''}{num(detailItem.qty) - num(detailItem.reqQty)}
                    </Tag>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="发布时间">{fmtDateTime(plan?.publishedAt)}</Descriptions.Item>
              </Descriptions>

              <div style={{ fontWeight: 700, margin: '16px 0 8px', color: '#1f3a52' }}>
                数量变更记录 <span style={{ fontWeight: 400, fontSize: 12, color: '#7b8fa0' }}>（共 {detailChanges.length} 次）</span>
              </div>
              <Table<QtyChange>
                rowKey="id"
                size="small"
                pagination={false}
                dataSource={detailChanges}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数量变更记录" /> }}
                columns={[
                  { title: '时间', dataIndex: 'changedAt', width: 142, render: (v) => fmtDateTime(v) },
                  { title: '变更前', dataIndex: 'beforeQty', width: 76, align: 'right' },
                  { title: '差额', dataIndex: 'deltaQty', width: 78, align: 'right', render: (v) => <Tag color={v >= 0 ? 'blue' : 'red'}>{v > 0 ? '+' : ''}{v}</Tag> },
                  { title: '变更后', dataIndex: 'afterQty', width: 76, align: 'right' },
                  { title: '原因', dataIndex: 'reason', width: 104 },
                  { title: '变更依据', width: 130, render: (_: any, r: QtyChange) => <BasisCell record={r} /> },
                  { title: '备注', dataIndex: 'remark', ellipsis: true },
                  { title: '操作人', dataIndex: 'changedBy', width: 86 },
                ]}
              />
            </div>
          </Spin>
        )}
      </Modal>

      <Drawer open={historyOpen} onClose={() => setHistoryOpen(false)} width={760} title={historyTitle}>
        <Table<QtyChange>
          rowKey="id"
          size="small"
          loading={historyLoading}
          pagination={false}
          dataSource={historyRows}
          locale={{ emptyText: <Empty description="暂无变更记录" /> }}
          columns={[
            { title: '时间', dataIndex: 'changedAt', width: 140, render: (v) => fmtDateTime(v) },
            { title: '变更前', dataIndex: 'beforeQty', width: 78, align: 'right' },
            { title: '变更差额', dataIndex: 'deltaQty', width: 86, align: 'right', render: (v) => <Tag color={v >= 0 ? 'blue' : 'red'}>{v > 0 ? '+' : ''}{v}</Tag> },
            { title: '变更后', dataIndex: 'afterQty', width: 78, align: 'right' },
            { title: '原因', dataIndex: 'reason', width: 110 },
            { title: '变更依据', width: 140, render: (_: any, r: QtyChange) => <BasisCell record={r} /> },
            { title: '备注', dataIndex: 'remark', ellipsis: true },
            { title: '操作人', dataIndex: 'changedBy', width: 90 },
          ]}
        />
      </Drawer>
    </div>
  );
}