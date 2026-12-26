import { beijingToday } from '../beijingDate';
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Spin, message, Popconfirm } from 'antd';
import {
  LeftOutlined, RightOutlined, EditOutlined, InboxOutlined,
  CloseOutlined, PlusOutlined, RollbackOutlined, CheckOutlined, UploadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { PlanItem, PlanWo, ProductionPlan, QtyChange } from '../types';
import { fmtDateTime, num } from '../utils/format';
import { saveRevokedDraft } from '../utils/revokedDraft';
import { fileToCompressedDataUrl } from '../utils/image';

const REASONS = ['订单追加', '订单减少', '插单调整', '机台产能调整', '物料异常', '其他'];

function BasisLog({ change, onPreview }: { change: QtyChange; onPreview: (src: string) => void }) {
  if (change.basisType === '群消息截图') {
    return (
      <div className="m-qc-basis-row">
        依据：<b>群消息截图</b>
        {change.basisImg && (
          <img
            className="m-qc-basis-thumb"
            src={change.basisImg}
            alt="群消息截图"
            onClick={() => onPreview(change.basisImg as string)}
          />
        )}
      </div>
    );
  }
  if (change.basisType === '通知人') {
    return <div className="m-qc-basis-row">依据：通知人 <b>{change.basisText || '—'}</b></div>;
  }
  return null;
}

const STATUS_CLASS: Record<string, string> = {
  '生产': 'st-green',
  '流水线': 'st-blue',
  '待调机': 'st-amber',
  '待换模': 'st-orange',
  '待换状态': 'st-violet',
  '待计划': 'st-gray',
  '待人': 'st-amber',
  '修模': 'st-red',
  '修模堵孔飞边': 'st-red',
  '修模前膜热流道': 'st-red',
};

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function prettyRemark(text?: string) {
  if (!text) return '';
  return text.replace(/(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?/g, (_m, d: string, t: string) => (
    t === '00:00' ? d : `${d} ${t}`
  ));
}

export default function MobilePlans() {
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  const canEdit = hasRole('SUPERVISOR', 'ADMIN');
  const [date, setDate] = useState(beijingToday());
  const [today, setToday] = useState(beijingToday());
  const [plan, setPlan] = useState<ProductionPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(true);
  const [changesMap, setChangesMap] = useState<Record<string, QtyChange[]>>({});
  const [changeOpen, setChangeOpen] = useState(false);
  const [currentItem, setCurrentItem] = useState<PlanItem | null>(null);
  const [delta, setDelta] = useState<number>(0);
  const [reason, setReason] = useState('订单追加');
  const [remark, setRemark] = useState('');
  const [basisType, setBasisType] = useState<'通知人' | '群消息截图'>('通知人');
  const [basisText, setBasisText] = useState('');
  const [basisImg, setBasisImg] = useState('');
  const [basisBusy, setBasisBusy] = useState(false);
  const [previewImg, setPreviewImg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailItem, setDetailItem] = useState<PlanItem | null>(null);
  const [detailWo, setDetailWo] = useState<PlanWo | null>(null);

  const openDetail = async (item: PlanItem) => {
    setDetailItem(item);
    setDetailWo(null);
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const list = await api.get<PlanWo[]>('/plan-work-orders', { params: { keyword: item.woNo } }).catch(() => [] as PlanWo[]);
      setDetailWo((list || []).find((w) => w.planWoNo === item.woNo && w.name === item.name && w.material === item.material)
        || (list || []).find((w) => w.planWoNo === item.woNo) || null);
    } finally {
      setDetailLoading(false);
    }
  };

  const loadChanges = async (d: string, list: PlanItem[]) => {
    const changed = list.filter((it) => num(it.qty) !== num(it.reqQty));
    if (!changed.length) {
      setChangesMap({});
      return;
    }
    try {
      const entries = await Promise.all(
        changed.map(async (it) => {
          const rows = await api.get<QtyChange[]>(`/production-plans/by-date/${d}/items/${it.rowId}/qty-changes`)
            .catch(() => [] as QtyChange[]);
          const sorted = [...(rows || [])].sort((a, b) => (a.id || 0) - (b.id || 0));
          return [it.rowId, sorted] as const;
        }),
      );
      const map: Record<string, QtyChange[]> = {};
      entries.forEach(([rid, rows]) => { if (rows.length) map[rid] = rows; });
      setChangesMap(map);
    } catch {
      setChangesMap({});
    }
  };

  const load = async (d = date) => {
    setLoading(true);
    try {
      const data = await api.get<ProductionPlan>('/production-plans', { params: { date: d } });
      setPlan(data);
      setOpen(true);
      await loadChanges(d, data?.items || []);
    } catch {
      message.error('计划加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const init = () => {
      api.get('/bootstrap').then((b: any) => {
        const d = b?.today || beijingToday();
        setToday(d);
        setDate(d);
        load(d);
      }).catch(() => load(date));
    };
    init();
    window.addEventListener('zhisu:refresh', init);
    return () => window.removeEventListener('zhisu:refresh', init);
  }, []);

  const items = plan?.items || [];
  const isToday = date === today;
  const dateObj = dayjs(date);
  const dateLabel = isToday ? '今天' : WEEK[dateObj.day()];
  const subLabel = isToday ? `${WEEK[dateObj.day()]} · 今天` : '点此回到今天';

  const switchDate = (d: string) => {
    setDate(d);
    load(d);
  };

  const stats = useMemo(() => {
    const workItems = items.filter((i) => i.woNo);
    const machineRows = items.filter((i) => !i.woNo);
    const qty = workItems.reduce((s, i) => s + num(i.qty), 0);
    return {
      workCount: workItems.length,
      machineCount: machineRows.length,
      qty,
      machines: new Set(workItems.map((i) => i.machine).filter((m) => m && m !== '未分配')).size,
    };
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
    if (!delta) return message.warning('请输入非 0 的变更数量');
    if (num(currentItem.qty) + num(delta) < 0) return message.warning('变更后的数量不能小于 0');
    if (basisType === '通知人' && !basisText.trim()) return message.warning('请填写变更依据通知人');
    if (basisType === '群消息截图' && !basisImg) return message.warning('请上传群消息截图');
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
    } catch {
      // 拦截器提示
    } finally {
      setSubmitting(false);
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
      // 拦截器提示
    }
  };

  return (
    <div className="m-page">
      <div className="m-datebar">
        <button type="button" className="m-date-arrow" aria-label="前一天" onClick={() => switchDate(dateObj.subtract(1, 'day').format('YYYY-MM-DD'))}>
          <LeftOutlined />
        </button>
        <div className="m-date-main">
          <div className="m-date-big">{dateObj.format('MM月DD日')}</div>
          <div className="m-date-sub">{subLabel}</div>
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

      {!isToday && (
        <div className="m-back-today-row">
          <button type="button" className="m-chip-btn" onClick={() => switchDate(today)}>
            回到今天 · {today}
          </button>
        </div>
      )}

      <Spin spinning={loading}>
        {!plan || items.length === 0 ? (
          <div className="m-empty m-empty-ref">
            <div className="m-empty-icon"><InboxOutlined /></div>
            <p>{isToday ? '今天' : dateLabel}（{date}）还没有已发布的生产计划</p>
            {canEdit ? (
              <button type="button" className="m-btn primary" onClick={() => navigate('/planning', { state: { date } })}>
                <PlusOutlined /> 编制计划
              </button>
            ) : (
              <p className="m-empty-sub">可点击上方日期栏切换其他日期查看</p>
            )}
          </div>
        ) : (
          <>
            <div className="m-list-meta">共 1 条已发布的生产计划</div>
            <div className={`m-plan-ref ${open ? 'open' : ''}`}>
              <button type="button" className="m-plan-sum" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
                <div className="m-plan-top">
                  <span className="m-plan-no">{plan.planNo || '—'}</span>
                  <span className="m-chip green">已发布</span>
                  {isToday && canEdit && <span className="m-chip amber">当天可撤销</span>}
                  <span className="m-plan-arrow"><RightOutlined /></span>
                </div>
                <div className="m-plan-meta">
                  排产日期 {date}
                  {' · '}
                  {[stats.workCount ? `${stats.workCount} 条工单` : '', stats.machineCount ? `${stats.machineCount} 条机台登记` : ''].filter(Boolean).join(' + ') || '0 条'}
                  {plan.publishedAt ? ` · 发布于 ${fmtDateTime(plan.publishedAt)}` : ''}
                </div>
                <div className="m-plan-preview">
                  {items.slice(0, 3).map((it) => `${it.machine} · ${it.woNo || it.machineState}`).join('，')}
                  {items.length > 3 ? ` 等 ${items.length} 条` : ''}
                </div>
              </button>

              {open && (
                <div className="m-plan-body">
                  {items.map((it, idx) => {
                    const isMachine = !it.woNo;
                    const changes = changesMap[it.rowId] || [];
                    const curQty = num(it.qty);
                    const origQty = changes.length ? num(changes[0].beforeQty) : curQty;
                    const isChanged = changes.length > 0 || curQty !== num(it.reqQty);
                    return (
                      <div className={`m-plan-item ${isMachine ? 'is-machine' : ''}`} key={it.rowId}>
                        <div className="m-item-l1">
                          <span className="m-item-seq">{idx + 1}</span>
                          {isMachine ? (
                            <span className="m-item-wo">{it.machine}</span>
                          ) : (
                            <button type="button" className="m-item-wo m-item-wo-btn" onClick={() => openDetail(it)}>
                              {it.woNo}
                            </button>
                          )}
                          {!isMachine && <span className="m-item-machine">{it.machine}</span>}
                          <span className={`st ${STATUS_CLASS[it.machineState] || 'st-gray'}`}>{it.machineState || '—'}</span>
                          {isMachine && <span className="m-item-tag">机台登记</span>}
                          {!isMachine && (
                            isChanged ? (
                              <span className="m-item-q changed">
                                原 {num(origQty).toLocaleString()}<span className="ar">→</span>现 {curQty.toLocaleString()}
                              </span>
                            ) : (
                              <span className="m-item-q">计划 {curQty.toLocaleString()}</span>
                            )
                          )}
                        </div>
                        {!isMachine && <div className="m-item-name">{it.name || '—'}</div>}
                        {it.remark && <div className="m-item-rm">备注：{prettyRemark(it.remark)}</div>}
                        {!isMachine && (
                          <div className="m-item-ops">
                            {canEdit ? (
                              <button type="button" className="m-qc-btn" onClick={() => openChange(it)}>
                                <EditOutlined /> 数量变更
                              </button>
                            ) : (
                              <span className="m-item-qtip">只读查看</span>
                            )}
                            {changes.length ? (
                              <span className="m-item-changed-t">
                                已变更 {changes.length} 次 · 原数量 {num(origQty).toLocaleString()} 已保留
                              </span>
                            ) : (
                              <span className="m-item-qtip">
                                当前排产 {curQty.toLocaleString()} / 需求 {num(it.reqQty).toLocaleString()}
                              </span>
                            )}
                          </div>
                        )}
                        {!isMachine && changes.length > 0 && (
                          <div className="m-qc-log">
                            {changes.map((c, ci) => (
                              <div className="m-qc-log-row" key={c.id || ci}>
                                <div>
                                  第 {changes.length - ci} 次 · 数量 <s>{num(c.beforeQty).toLocaleString()}</s>
                                  <span className="to"> → </span>
                                  <b>{num(c.afterQty).toLocaleString()}</b> · 原因：<b>{c.reason || '未填写'}</b>
                                </div>
                                <BasisLog change={c} onPreview={setPreviewImg} />
                                {c.remark && <div>备注：{c.remark}</div>}
                                <span className="m-qc-log-meta">
                                  {c.changedAt ? fmtDateTime(c.changedAt) : '—'} · 操作人 {c.changedBy || '—'}（系统自动记录）
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="m-plan-foot">
                <span className="m-plan-foot-t">共 {items.length} 行{stats.qty > 0 ? ` · 计划 ${stats.qty.toLocaleString()}` : ''}</span>
                <div className="m-plan-foot-ops">
                  {canEdit && isToday && (
                    <Popconfirm title="撤销当日已发布计划？" okText="确认撤销" cancelText="取消" onConfirm={revokeToday}>
                      <button type="button" className="m-btn-line danger"><RollbackOutlined /> 撤销计划</button>
                    </Popconfirm>
                  )}
                  {canEdit && (
                    <button type="button" className="m-btn-addrow" onClick={() => navigate('/planning', { state: { date } })}>
                      <PlusOutlined /> 新增计划
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </Spin>

      <Modal
        open={detailOpen}
        title={null}
        footer={null}
        centered
        width="92%"
        closable={false}
        rootClassName="m-modal"
        onCancel={() => setDetailOpen(false)}
      >
        {detailItem && (
          <div className="m-detail">
            <div className="m-detail-head">
              <div>
                <div className="m-detail-kicker">工单详情 · 来源：金蝶云星空</div>
                <div className="m-detail-title">
                  <h3>{detailItem.woNo}</h3>
                  <span className="m-chip green">已排产</span>
                </div>
                <div className="m-qc-msub">{detailItem.machine} · {detailItem.machineState} · {date}</div>
              </div>
              <button type="button" className="m-sheet-close" onClick={() => setDetailOpen(false)} aria-label="关闭">
                <CloseOutlined />
              </button>
            </div>
            <Spin spinning={detailLoading}>
              <div className="m-detail-grid">
                <div className="d-f"><label>品名</label><div className="v">{detailWo?.name || detailItem.name || '—'}</div></div>
                <div className="d-f"><label>用料</label><div className="v">{detailWo?.material || detailItem.material || '—'}</div></div>
                <div className="d-f"><label>对应成品（状态）</label><div className="v">{detailWo?.finished || detailItem.finishedState || '—'}</div></div>
                <div className="d-f"><label>客户料号 / 规格</label><div className="v">{detailWo?.spec || detailItem.spec || '—'}</div></div>
                <div className="d-f"><label>客户</label><div className="v">{detailWo?.customer || detailItem.customer || '—'}</div></div>
                <div className="d-f"><label>销售代表</label><div className="v">{detailWo?.sales || detailItem.sales || '—'}</div></div>
                <div className="d-f"><label>模具号</label><div className="v">{detailWo?.mold || detailItem.mold || '—'}</div></div>
                <div className="d-f"><label>需求数量</label><div className="v qty">{num(detailWo?.qty ?? detailItem.reqQty).toLocaleString()}</div></div>
                {(detailWo?.process || detailItem.process) && (
                  <div className="d-f"><label>工艺要求</label><div className="v">{detailWo?.process || detailItem.process}</div></div>
                )}
                {detailWo?.cavities != null && (
                  <div className="d-f"><label>穴数</label><div className="v">{detailWo.cavities}</div></div>
                )}
                <div className="d-f"><label>当前计划数量</label><div className="v qty">{num(detailItem.qty).toLocaleString()}</div></div>
                <div className="d-f"><label>变更差额</label><div className={`v ${num(detailItem.qty) - num(detailItem.reqQty) > 0 ? 'plus' : num(detailItem.qty) - num(detailItem.reqQty) < 0 ? 'minus' : ''}`}>{num(detailItem.qty) - num(detailItem.reqQty) === 0 ? '0' : `${num(detailItem.qty) - num(detailItem.reqQty) > 0 ? '+' : ''}${num(detailItem.qty) - num(detailItem.reqQty)}`}</div></div>
                <div className="d-f"><label>开工日期</label><div className="v">{detailWo?.startDate || detailItem.startDate || '—'}</div></div>
                <div className="d-f"><label>下达日期</label><div className="v">{detailWo?.releaseDate || detailItem.releaseDate || '—'}</div></div>
                <div className="d-f span2"><label>工单备注</label><div className={`v ${detailWo?.remark ? '' : 'muted'}`}>{prettyRemark(detailWo?.remark) || '无'}</div></div>
                <div className="d-f span2"><label>备注</label><div className={`v ${detailItem.remark ? '' : 'muted'}`}>{prettyRemark(detailItem.remark || detailWo?.planRemark) || '无'}</div></div>
                <div className="d-f"><label>计划单号</label><div className="v">{plan?.planNo || '—'}</div></div>
                <div className="d-f"><label>发布时间</label><div className="v">{fmtDateTime(plan?.publishedAt)}</div></div>
              </div>
              {(changesMap[detailItem.rowId] || []).length > 0 && (
                <>
                  <div className="m-detail-section-title">数量变更记录</div>
                  <div className="m-qc-log" style={{ marginLeft: 0 }}>
                    {(changesMap[detailItem.rowId] || []).map((c, ci) => (
                      <div className="m-qc-log-row" key={c.id || ci}>
                        <div>
                          第 {ci + 1} 次 · 数量 <s>{num(c.beforeQty).toLocaleString()}</s>
                          <span className="to"> → </span>
                          <b>{num(c.afterQty).toLocaleString()}</b> · 原因：<b>{c.reason || '未填写'}</b>
                        </div>
                        <BasisLog change={c} onPreview={setPreviewImg} />
                        {c.remark && <div>备注：{c.remark}</div>}
                        <span className="m-qc-log-meta">
                          {c.changedAt ? fmtDateTime(c.changedAt) : '—'} · 操作人 {c.changedBy || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Spin>
            <div className="m-detail-foot">
              <button type="button" className="m-btn primary full" onClick={() => setDetailOpen(false)}>关闭</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!previewImg}
        title={null}
        footer={null}
        centered
        width="92%"
        rootClassName="m-modal"
        onCancel={() => setPreviewImg('')}
      >
        {previewImg && (
          <div className="m-basis-preview-modal">
            <img src={previewImg} alt="群消息截图" />
            <button type="button" className="m-btn primary full" onClick={() => setPreviewImg('')}>关闭</button>
          </div>
        )}
      </Modal>

      <Modal
        open={changeOpen}
        title={null}
        footer={null}
        centered
        width="92%"
        closable={false}
        rootClassName="m-modal"
        onCancel={() => setChangeOpen(false)}
      >
        {currentItem && (
          <div className="m-qc-sheet">
            <div className="m-qc-head">
              <div>
                <div className="m-qc-kicker">排产数量变更 · 留痕可追溯</div>
                <h3>{currentItem.woNo} · {currentItem.name || '未命名'}</h3>
                <div className="m-qc-msub">{currentItem.machine} · {currentItem.machineState} · {date}</div>
              </div>
              <button type="button" className="m-sheet-close" onClick={() => setChangeOpen(false)}><CloseOutlined /></button>
            </div>
            <div className="m-qc-cur">
              <div><span>需求数量</span><b>{num(currentItem.reqQty).toLocaleString()}</b></div>
              <div><span>当前排产</span><b>{num(currentItem.qty).toLocaleString()}</b></div>
              <div><span>本次变更</span><b className={delta > 0 ? 'plus' : delta < 0 ? 'minus' : ''}>{delta > 0 ? `+${delta}` : delta}</b></div>
            </div>
            <label className="m-qc-field">
              <span>变更后数量</span>
              <div className="m-qc-stepper">
                <button type="button" onClick={() => setDelta((d) => d - 100)}>−100</button>
                <input
                  type="number"
                  inputMode="numeric"
                  value={num(currentItem.qty) + num(delta)}
                  onChange={(e) => setDelta(num(e.target.value) - num(currentItem.qty))}
                />
                <button type="button" onClick={() => setDelta((d) => d + 100)}>+100</button>
              </div>
            </label>
            <div className="m-qc-field">
              <span>变更原因</span>
              <div className="m-qc-chips">
                {REASONS.map((r) => (
                  <button type="button" key={r} className={`m-qc-chip ${reason === r ? 'active' : ''}`} onClick={() => setReason(r)}>
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div className="m-qc-field">
              <span>变更依据 <i className="m-qc-req">*</i> <small>二选一：群消息截图 或 通知人</small></span>
              <div className="m-basis-seg">
                <button type="button" className={basisType === '通知人' ? 'active' : ''} onClick={() => setBasisType('通知人')}>通知人</button>
                <button type="button" className={basisType === '群消息截图' ? 'active' : ''} onClick={() => setBasisType('群消息截图')}>群消息截图</button>
              </div>
              {basisType === '通知人' ? (
                <input
                  className="m-basis-input"
                  value={basisText}
                  maxLength={100}
                  onChange={(e) => setBasisText(e.target.value)}
                  placeholder="填写通知人，如：销售 陈立 / 计划 王敏"
                />
              ) : basisImg ? (
                <div className="m-basis-preview">
                  <img src={basisImg} alt="群消息截图" onClick={() => setPreviewImg(basisImg)} />
                  <label className="m-basis-reupload">
                    重新上传
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleBasisFile(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              ) : (
                <label className="m-basis-upload">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleBasisFile(f);
                      e.target.value = '';
                    }}
                  />
                  <UploadOutlined />
                  <span>{basisBusy ? '图片处理中…' : '上传群消息截图'}</span>
                </label>
              )}
            </div>
            <label className="m-qc-field">
              <span>备注说明（选填）</span>
              <textarea rows={2} placeholder="补充说明（选填）" value={remark} onChange={(e) => setRemark(e.target.value)} />
            </label>
            <div className="m-qc-warn">变更后会保留原数量，并自动记录时间与操作人。</div>
            <button type="button" className="m-btn primary full" disabled={submitting} onClick={submitChange}>
              <CheckOutlined /> {submitting ? '保存中…' : '确认变更并留痕'}
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}