import React, { useEffect, useState } from 'react';
import { Spin, Input, message } from 'antd';
import { SearchOutlined, SyncOutlined, ReloadOutlined, DatabaseOutlined, RightOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { ArchiveItem } from '../types';
import { fmtDateTime } from '../utils/format';
import { Drawer } from 'antd';

const SEGMENTS = [
  { key: 'person', label: '人员', nameField: 'name', subFields: ['position', 'team', 'status'] },
  { key: 'packaging', label: '包装', nameField: 'materialName', subFields: ['spec', 'container', 'status'] },
  { key: 'product', label: '产品', nameField: 'name', subFields: ['spec', 'supplier', 'status'] },
  { key: 'equipment', label: '设备', nameField: 'name', subFields: ['model', 'weight', 'status'] },
];

const LABELS: Record<string, string> = {
  id: '编码', name: '名称', materialName: '包材名称', position: '岗位', workshop: '车间',
  team: '班组', shift: '班次', rest: '休息制度', status: '状态', container: '容器',
  type: '类型', color: '颜色', spec: '规格', loadQty: '装载量', unit: '单位', version: '版本',
  supplier: '供应商', model: '型号', weight: '锁模力/吨位', updatedAt: '更新时间',
};

export default function MobileArchives() {
  const { hasRole } = useAuth();
  const canSync = hasRole('SUPERVISOR', 'ADMIN');
  const [seg, setSeg] = useState('person');
  const [keyword, setKeyword] = useState('');
  const [rows, setRows] = useState<ArchiveItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [detail, setDetail] = useState<ArchiveItem | null>(null);

  const config = SEGMENTS.find((s) => s.key === seg) || SEGMENTS[0];

  const load = async (s = seg, kw = keyword) => {
    setLoading(true);
    try {
      const data = await api.get<ArchiveItem[]>('/archives', { params: { seg: s, keyword: kw || undefined } });
      setRows(data || []);
    } catch {
      message.error('档案加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(seg, keyword); }, [seg]);

  const doSync = async () => {
    setSyncing(true);
    try {
      const res = await api.post<any>('/archives/sync', undefined, { params: { type: seg } });
      message.success(res?.message || '档案同步完成');
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const display = (v: any) => {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDateTime(v);
    return String(v);
  };

  return (
    <div className="m-page">
      <div className="m-page-head">
        <div>
          <h1>基础档案</h1>
          <p>{config.label}档案 · 共 {rows.length} 条</p>
        </div>
        <button type="button" className="m-icon-btn" onClick={() => load()}><ReloadOutlined /></button>
      </div>

      <div className="m-pill-filter">
        {SEGMENTS.map((s) => (
          <button
            key={s.key}
            type="button"
            className={seg === s.key ? 'active' : ''}
            onClick={() => { setSeg(s.key); load(s.key, keyword); }}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="m-search-row">
        <div className="m-search-input">
          <SearchOutlined />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') load(seg, keyword); }}
            placeholder={`搜索${config.label}档案`}
          />
        </div>
        <button type="button" className="m-icon-btn" onClick={() => load(seg, keyword)}><SearchOutlined /></button>
      </div>

      {canSync && (
        <div className="m-toolbar-row">
          <button type="button" className="m-soft-btn" disabled={syncing} onClick={doSync}>
            <SyncOutlined spin={syncing} /> 同步{config.label}档案
          </button>
        </div>
      )}

      <Spin spinning={loading}>
        {rows.length === 0 ? (
          <div className="m-empty">
            <div className="m-empty-icon"><DatabaseOutlined /></div>
            <div className="m-empty-title">暂无{config.label}档案</div>
            <div className="m-empty-desc">可更换关键词或同步档案数据</div>
          </div>
        ) : (
          <div className="m-card-list">
            {rows.map((r) => {
              const title = r[config.nameField] || r.name || r.id || '未命名';
              return (
                <button type="button" className="m-archive-card" key={`${seg}-${r.id || title}`} onClick={() => setDetail(r)}>
                  <div className="m-archive-icon">{(config.label || '档').slice(0, 1)}</div>
                  <div className="m-archive-body">
                    <b>{display(title)}</b>
                    <span>
                      {config.subFields.map((f) => r[f] !== undefined && r[f] !== '' ? display(r[f]) : null).filter(Boolean).join(' · ') || r.id}
                    </span>
                  </div>
                  <RightOutlined className="m-shortcut-arrow" />
                </button>
              );
            })}
          </div>
        )}
      </Spin>

      <Drawer
        open={!!detail}
        onClose={() => setDetail(null)}
        placement="bottom"
        height="72%"
        title={`${config.label}档案详情`}
        className="m-drawer"
      >
        {detail && (
          <div className="m-detail-list">
            {Object.entries(detail).filter(([k]) => k !== 'changes').map(([k, v]) => (
              <div className="m-detail-row" key={k}>
                <span>{LABELS[k] || k}</span>
                <b>{display(v)}</b>
              </div>
            ))}
          </div>
        )}
      </Drawer>
    </div>
  );
}