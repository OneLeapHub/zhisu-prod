import React, { useEffect, useState } from 'react';
import { Tabs, Input, Button, Table, Tag, Space, Drawer, Descriptions, Timeline, message, Empty } from 'antd';
import { SyncOutlined, ReloadOutlined, DownloadOutlined, EyeOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import { useAuth } from '../auth';
import type { ArchiveItem } from '../types';
import { exportExcel, fmtDateTime } from '../utils/format';

interface SegConfig {
  key: string;
  label: string;
  nameField: string;
  columns: { title: string; dataIndex: string; width?: number; align?: 'left' | 'right' | 'center'; render?: (v: any) => React.ReactNode }[];
}

const statusRender = (v: any) => {
  const s = String(v || '—');
  const color = s === '在岗' || s === '启用' || s === '正常' ? 'green' : s.includes('停') || s.includes('离') ? 'red' : 'default';
  return <Tag color={color}>{s}</Tag>;
};

const SEGMENTS: SegConfig[] = [
  {
    key: 'person', label: '人员档案', nameField: 'name',
    columns: [
      { title: '工号', dataIndex: 'id', width: 92 },
      { title: '姓名', dataIndex: 'name', width: 92 },
      { title: '岗位', dataIndex: 'position', width: 110 },
      { title: '车间', dataIndex: 'workshop', width: 100 },
      { title: '班组', dataIndex: 'team', width: 90 },
      { title: '班次', dataIndex: 'shift', width: 90 },
      { title: '休息制度', dataIndex: 'rest', width: 120 },
      { title: '状态', dataIndex: 'status', width: 80, render: statusRender },
      { title: '更新时间', dataIndex: 'updatedAt', width: 140, render: (v) => fmtDateTime(v) },
    ],
  },
  {
    key: 'packaging', label: '包装档案', nameField: 'materialName',
    columns: [
      { title: '编码', dataIndex: 'id', width: 92 },
      { title: '包材名称', dataIndex: 'materialName', width: 130 },
      { title: '容器', dataIndex: 'container', width: 100 },
      { title: '类型', dataIndex: 'type', width: 90 },
      { title: '颜色', dataIndex: 'color', width: 80 },
      { title: '规格', dataIndex: 'spec', width: 130 },
      { title: '装载量', dataIndex: 'loadQty', width: 84, align: 'right' },
      { title: '单位', dataIndex: 'unit', width: 64 },
      { title: '状态', dataIndex: 'status', width: 80, render: statusRender },
      { title: '版本', dataIndex: 'version', width: 66 },
    ],
  },
  {
    key: 'product', label: '产品档案', nameField: 'name',
    columns: [
      { title: '产品编码', dataIndex: 'id', width: 100 },
      { title: '产品名称', dataIndex: 'name', width: 170 },
      { title: '规格', dataIndex: 'spec', width: 170 },
      { title: '供应商', dataIndex: 'supplier', width: 150 },
      { title: '车间', dataIndex: 'workshop', width: 110 },
      { title: '状态', dataIndex: 'status', width: 80, render: statusRender },
      { title: '更新时间', dataIndex: 'updatedAt', width: 140, render: (v) => fmtDateTime(v) },
    ],
  },
  {
    key: 'equipment', label: '设备档案', nameField: 'name',
    columns: [
      { title: '设备编号', dataIndex: 'id', width: 100 },
      { title: '设备名称', dataIndex: 'name', width: 150 },
      { title: '型号', dataIndex: 'model', width: 130 },
      { title: '克重', dataIndex: 'weight', width: 110 },
      { title: '状态', dataIndex: 'status', width: 84, render: statusRender },
      { title: '更新时间', dataIndex: 'updatedAt', width: 140, render: (v) => fmtDateTime(v) },
    ],
  },
];

export default function ArchivesPage() {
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

  const doExport = () => {
    if (!rows.length) return message.info('暂无档案可导出');
    const cols = config.columns;
    const data = rows.map((r) => {
      const o: Record<string, any> = {};
      cols.forEach((c) => { o[c.title] = r[c.dataIndex]; });
      return o;
    });
    exportExcel(data, `${config.label}-${new Date().toISOString().slice(0, 10)}`, config.label);
  };

  return (
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">基础档案</h1>
          <div className="page-sub">
            {seg === 'person'
              ? '人员档案由集成中心从飞书同步（集成中心每日 24:00 同步飞书成员，本系统每日 02:00 自动拉取，也可点「同步档案」立即拉取）'
              : '人员、包装、产品、设备主数据集中查询与同步，保留字段变更记录'}
          </div>
        </div>
        <Space wrap>
          <Input.Search
            allowClear
            placeholder="搜索编号 / 名称 / 规格 / 状态"
            style={{ width: 260 }}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onSearch={(v) => load(seg, v)}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()} loading={loading}>刷新</Button>
          <Button icon={<DownloadOutlined />} onClick={doExport}>导出 Excel</Button>
          {canSync && <Button type="primary" icon={<SyncOutlined />} onClick={doSync} loading={syncing}>同步档案</Button>}
        </Space>
      </div>

      <div className="panel">
        <Tabs
          activeKey={seg}
          onChange={(k) => { setSeg(k); setKeyword(''); }}
          items={SEGMENTS.map((s) => ({ key: s.key, label: s.label }))}
        />
        <Table<ArchiveItem>
          rowKey={(r) => `${seg}-${r.bizId || r.id}`}
          size="small"
          loading={loading}
          dataSource={rows}
          pagination={{ pageSize: 12, size: 'small', showSizeChanger: false }}
          locale={{ emptyText: <Empty description="暂无档案数据" /> }}
          scroll={{ x: 1050 }}
          columns={[
            ...config.columns,
            {
              title: '操作', width: 86, fixed: 'right',
              render: (_: any, r: ArchiveItem) => (
                <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setDetail(r)}>详情</Button>
              ),
            },
          ]}
        />
      </div>

      <Drawer
        title={`${config.label}详情 · ${detail?.[config.nameField] || detail?.id || ''}`}
        open={!!detail}
        onClose={() => setDetail(null)}
        width={620}
      >
        {detail && (
          <>
            <Descriptions bordered size="small" column={2} styles={{ label: { width: 104 } }}>
              {Object.entries(detail)
                .filter(([k]) => !['changes', 'change'].includes(k))
                .map(([k, v]) => (
                  <Descriptions.Item key={k} label={k}>
                    {v === null || v === undefined || v === '' ? '—' : String(v)}
                  </Descriptions.Item>
                ))}
            </Descriptions>
            <div style={{ marginTop: 18, fontWeight: 700, color: '#14394f' }}>变更记录</div>
            <div style={{ marginTop: 12 }}>
              {(detail.changes || []).length ? (
                <Timeline
                  items={(detail.changes || []).map((c: any, i: number) => ({
                    key: i,
                    color: i === 0 ? 'blue' : 'gray',
                    children: (
                      <div>
                        <div style={{ fontWeight: 600 }}>{c.field}：{c.before} → {c.after}</div>
                        <div style={{ color: '#7a8d9a', fontSize: 12 }}>{c.at} · {c.by}</div>
                      </div>
                    ),
                  }))}
                />
              ) : (
                <Empty description="暂无变更记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
            </div>
          </>
        )}
      </Drawer>
    </div>
  );
}