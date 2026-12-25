import React, { useEffect, useState } from 'react';
import {
  Button, DatePicker, Descriptions, Drawer, Empty, Image as AntImage, Input, Popconfirm,
  Select, Space, Table, Tag, message,
} from 'antd';
import {
  DeleteOutlined, DownloadOutlined, EyeOutlined, ReloadOutlined, SearchOutlined,
} from '@ant-design/icons';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAuth } from '../auth';
import { exportExcel, fmtDateTime } from '../utils/format';

interface EmpWorkRow {
  id: number;
  workDate: string;
  employeeUsername?: string;
  employeeName?: string;
  operator?: string;
  machine?: string;
  machineCode?: string;
  productionLine?: string;
  workshop?: string;
  operationMethod?: string;
  machineType?: string;
  productName?: string;
  specification?: string;
  productionQty?: number;
  qualifiedQty?: number;
  defectQty?: number;
  defectDesc?: string;
  productCodeStart?: string;
  productCodeEnd?: string;
  shift?: string;
  machineHours?: number;
  cavityCount?: number;
  cavityBlockedCount?: number;
  moldMaterialTypes?: number;
  moldBlockedProducts?: number;
  remark?: string;
  robotArm?: string;
  abnormality?: string;
  abnormalStart?: string;
  abnormalEnd?: string;
  totalMoldShots?: number;
  workOrderCode?: string;
  materialCode?: string;
  hasPhoto?: boolean;
  hasTagPhoto?: boolean;
  hasLabelPhoto?: boolean;
  materialPhoto?: string;
  materialTagPhoto?: string;
  labelPhoto?: string;
  status?: string;
  submittedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface Query {
  range: [Dayjs, Dayjs] | null;
  status: string;
  machine: string;
  shift: string;
  keyword: string;
}

const EMPTY_QUERY: Query = { range: null, status: '', machine: '', shift: '', keyword: '' };

export default function InjectionWorksPage() {
  const { hasRole } = useAuth();
  const canManage = hasRole('ADMIN', 'MANAGER');
  const title = canManage ? '注塑报工管理' : '注塑车间工作明细';
  const [rows, setRows] = useState<EmpWorkRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState<Query>(EMPTY_QUERY);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<EmpWorkRow | null>(null);

  const buildParams = (q: Query) => ({
    dateFrom: q.range?.[0] ? q.range[0].format('YYYY-MM-DD') : undefined,
    dateTo: q.range?.[1] ? q.range[1].format('YYYY-MM-DD') : undefined,
    status: q.status || undefined,
    machine: q.machine.trim() || undefined,
    shift: q.shift || undefined,
    keyword: q.keyword.trim() || undefined,
  });

  const load = async (q = query) => {
    setLoading(true);
    try {
      const data = await api.get<EmpWorkRow[]>('/employee-reports/manage', { params: buildParams(q) });
      setRows(data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(EMPTY_QUERY);
  }, []);

  const patchQuery = (patch: Partial<Query>) => {
    const next = { ...query, ...patch };
    setQuery(next);
    return next;
  };

  const reset = () => {
    setQuery(EMPTY_QUERY);
    load(EMPTY_QUERY);
  };

  const openDetail = async (row: EmpWorkRow) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(row);
    try {
      const full = await api.get<EmpWorkRow>(`/employee-reports/manage/${row.id}`);
      setDetail(full || row);
    } finally {
      setDetailLoading(false);
    }
  };

  const remove = async (row: EmpWorkRow) => {
    await api.delete(`/employee-reports/manage/${row.id}`);
    message.success('注塑报工记录已删除');
    await load();
  };

  const doExport = () => {
    if (!rows.length) return message.info('暂无注塑车间工作明细可导出');
    exportExcel(rows.map((r) => ({
      工作日期: r.workDate,
      员工: r.employeeName || '',
      操作人员: r.operator || '',
      机台编码: r.machineCode || '',
      设备机台号: r.machine || '',
      生产车间: r.workshop || '',
      班次: r.shift || '',
      生产线: r.productionLine || '',
      操作方式: r.operationMethod || '',
      机台类型: r.machineType || '',
      产品名称: r.productName || '',
      名称规格: r.specification || '',
      物料编码: r.materialCode || '',
      生产数量: r.productionQty ?? 0,
      合格数量: r.qualifiedQty ?? 0,
      次品数量: r.defectQty ?? 0,
      次品描述: r.defectDesc || '',
      产品编码开始: r.productCodeStart || '',
      产品编码结束: r.productCodeEnd || '',
      总机时: r.machineHours ?? 0,
      本物料型腔数: r.cavityCount ?? 0,
      本物料型腔堵孔数: r.cavityBlockedCount ?? 0,
      模具型物料种类数量: r.moldMaterialTypes ?? 0,
      模具型堵孔几种产品: r.moldBlockedProducts ?? 0,
      备注: r.remark || '',
      是否使用机械臂: r.robotArm || '',
      异常情况: r.abnormality || '',
      异常时间起: fmtDateTime(r.abnormalStart),
      异常时间止: fmtDateTime(r.abnormalEnd),
      出模总次数: r.totalMoldShots ?? 0,
      工单码: r.workOrderCode || '',
      状态: r.status || '',
      提交时间: r.submittedAt ? fmtDateTime(r.submittedAt) : '',
    })), `注塑车间工作明细-${dayjs().format('YYYYMMDD')}`, '注塑车间工作明细');
  };

  return (
    <div className="page-shell">
      <div className="page-head">
        <div>
          <h1 className="page-title">{title}</h1>
          <div className="page-sub">
            {canManage
              ? '集中管理员工移动端提交的注塑报工记录，可筛选、查看详情、导出和删除'
              : '查看员工移动端提交的注塑报工记录，支持按日期、机台、状态筛选和导出'}
          </div>
        </div>
        <Space wrap>
          <Select
            style={{ width: 118 }}
            placeholder="全部状态"
            allowClear
            value={query.status || undefined}
            options={[
              { label: '已提交', value: '已提交' },
              { label: '草稿', value: '草稿' },
            ]}
            onChange={(v) => {
              const next = patchQuery({ status: v || '' });
              load(next);
            }}
          />
          <Select
            style={{ width: 106 }}
            placeholder="全部班次"
            allowClear
            value={query.shift || undefined}
            options={[
              { label: '白班', value: '白班' },
              { label: '夜班', value: '夜班' },
            ]}
            onChange={(v) => {
              const next = patchQuery({ shift: v || '' });
              load(next);
            }}
          />
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="机台号"
            style={{ width: 112 }}
            value={query.machine}
            onChange={(e) => setQuery((q) => ({ ...q, machine: e.target.value }))}
            onPressEnter={() => load()}
          />
          <DatePicker.RangePicker
            allowClear
            value={query.range}
            style={{ width: 238 }}
            onChange={(v) => {
              const next = patchQuery({ range: v && v[0] && v[1] ? [v[0], v[1]] : null });
              load(next);
            }}
          />
          <Input.Search
            allowClear
            placeholder="员工 / 操作人员 / 物料编码 / 次品描述"
            style={{ width: 250 }}
            value={query.keyword}
            onChange={(e) => setQuery((q) => ({ ...q, keyword: e.target.value }))}
            onSearch={() => load()}
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={() => load()} loading={loading}>查询</Button>
          <Button onClick={reset}>重置</Button>
          <Button icon={<ReloadOutlined />} onClick={() => load()} loading={loading}>刷新</Button>
          <Button icon={<DownloadOutlined />} onClick={doExport}>导出 Excel</Button>
        </Space>
      </div>

      <div className="panel">
        <div className="panel-title">
          <span>注塑车间工作明细（{rows.length} 条）</span>
          <Space size={12}>
            <Tag color="green">已提交 {rows.filter((r) => r.status === '已提交').length}</Tag>
            <Tag color="orange">草稿 {rows.filter((r) => r.status === '草稿').length}</Tag>
          </Space>
        </div>
        <Table<EmpWorkRow>
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={rows}
          scroll={{ x: 2880 }}
          pagination={{ pageSize: 12, size: 'small', showSizeChanger: false }}
          locale={{ emptyText: <Empty description="暂无注塑车间工作明细，员工在移动端提交报工后会显示在这里" /> }}
          columns={[
            { title: '工作日期', dataIndex: 'workDate', width: 108, fixed: 'left', sorter: (a, b) => String(a.workDate || '').localeCompare(String(b.workDate || '')) },
            { title: '员工', dataIndex: 'employeeName', width: 96, fixed: 'left', render: (v) => v || '—' },
            { title: '操作人员', dataIndex: 'operator', width: 104, render: (v) => v || '—' },
            { title: '设备机台号', dataIndex: 'machine', width: 100, render: (v) => v || '—' },
            { title: '机台编码', dataIndex: 'machineCode', width: 98, render: (v) => v || '—' },
            { title: '生产车间', dataIndex: 'workshop', width: 96, render: (v) => v || '—' },
            { title: '班次', dataIndex: 'shift', width: 76, render: (v) => v || '—' },
            { title: '生产线', dataIndex: 'productionLine', width: 96, render: (v) => v || '—' },
            { title: '操作方式', dataIndex: 'operationMethod', width: 90, render: (v) => v || '—' },
            { title: '机台类型', dataIndex: 'machineType', width: 90, render: (v) => v || '—' },
            { title: '产品名称', dataIndex: 'productName', width: 150, render: (v) => v ? <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v}</span> : '—' },
            { title: '名称规格', dataIndex: 'specification', width: 150, render: (v) => v ? <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v}</span> : '—' },
            { title: '物料编码', dataIndex: 'materialCode', width: 180, render: (v) => v ? <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v}</span> : '—' },
            { title: '生产数量', dataIndex: 'productionQty', width: 90, align: 'right', render: (v) => Number(v) || 0 },
            { title: '合格数量', dataIndex: 'qualifiedQty', width: 90, align: 'right', render: (v) => Number(v) || 0 },
            { title: '总机时(h)', dataIndex: 'machineHours', width: 94, align: 'right', sorter: (a, b) => Number(a.machineHours || 0) - Number(b.machineHours || 0), render: (v) => Number(v) || 0 },
            { title: '次品数量', dataIndex: 'defectQty', width: 88, align: 'right', render: (v) => Number(v) || 0 },
            { title: '次品描述', dataIndex: 'defectDesc', width: 150, render: (v) => v ? <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v}</span> : '—' },
            { title: '工单码', dataIndex: 'workOrderCode', width: 130, render: (v) => v || '—' },
            { title: '异常情况', dataIndex: 'abnormality', width: 100, render: (v) => v && v !== '无' ? <Tag color="red">{v}</Tag> : '无' },
            { title: '备注', dataIndex: 'remark', width: 160, render: (v) => v ? <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{v}</span> : '—' },
            { title: '照片', dataIndex: 'hasPhoto', width: 88, render: (v, r) => (v || r.hasTagPhoto || r.hasLabelPhoto) ? <Tag color="blue">已上传{Number(!!v) + Number(!!r.hasTagPhoto) + Number(!!r.hasLabelPhoto)}张</Tag> : '—' },
            { title: '状态', dataIndex: 'status', width: 82, render: (v) => <Tag color={v === '已提交' ? 'green' : 'orange'}>{v || '—'}</Tag> },
            { title: '提交时间', dataIndex: 'submittedAt', width: 142, render: (v) => fmtDateTime(v) },
            {
              title: '操作', width: 142, fixed: 'right',
              render: (_, r) => (
                <Space size={4}>
                  <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => openDetail(r)}>详情</Button>
                  {canManage && (
                    <Popconfirm title="确认删除这条注塑报工记录？" onConfirm={() => remove(r)}>
                      <Button type="link" size="small" danger icon={<DeleteOutlined />}>删除</Button>
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </div>

      <Drawer
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={600}
        title={`注塑车间工作明细${detail?.id ? ` #${detail.id}` : ''}`}
      >
        {detail && (
          <Descriptions bordered size="small" column={1} labelStyle={{ width: 150 }}>
            <Descriptions.Item label="工作日期">{detail.workDate || '—'}</Descriptions.Item>
            <Descriptions.Item label="员工">{detail.employeeName || '—'}</Descriptions.Item>
            <Descriptions.Item label="操作人员">{detail.operator || '—'}</Descriptions.Item>
            <Descriptions.Item label="设备机台号">{detail.machine || '—'}</Descriptions.Item>
            <Descriptions.Item label="机台编码">{detail.machineCode || '—'}</Descriptions.Item>
            <Descriptions.Item label="生产车间">{detail.workshop || '—'}</Descriptions.Item>
            <Descriptions.Item label="班次">{detail.shift || '—'}</Descriptions.Item>
            <Descriptions.Item label="生产线">{detail.productionLine || '—'}</Descriptions.Item>
            <Descriptions.Item label="操作方式">{detail.operationMethod || '—'}</Descriptions.Item>
            <Descriptions.Item label="机台类型">{detail.machineType || '—'}</Descriptions.Item>
            <Descriptions.Item label="产品名称">{detail.productName || '—'}</Descriptions.Item>
            <Descriptions.Item label="名称规格">{detail.specification || '—'}</Descriptions.Item>
            <Descriptions.Item label="物料编码">{detail.materialCode || '—'}</Descriptions.Item>
            <Descriptions.Item label="生产数量">{Number(detail.productionQty) || 0}</Descriptions.Item>
            <Descriptions.Item label="生产数量（合格）">{Number(detail.qualifiedQty) || 0}</Descriptions.Item>
            <Descriptions.Item label="次品数量">{Number(detail.defectQty) || 0}</Descriptions.Item>
            <Descriptions.Item label="次品描述">{detail.defectDesc || '—'}</Descriptions.Item>
            <Descriptions.Item label="产品编码开始">{detail.productCodeStart || '—'}</Descriptions.Item>
            <Descriptions.Item label="产品编码结束">{detail.productCodeEnd || '—'}</Descriptions.Item>
            <Descriptions.Item label="总机时">{Number(detail.machineHours) || 0} 小时</Descriptions.Item>
            <Descriptions.Item label="本物料型腔数">{Number(detail.cavityCount) || 0}</Descriptions.Item>
            <Descriptions.Item label="本物料型腔堵孔数">{Number(detail.cavityBlockedCount) || 0}</Descriptions.Item>
            <Descriptions.Item label="模具型物料种类数量">{Number(detail.moldMaterialTypes) || 0}</Descriptions.Item>
            <Descriptions.Item label="模具型堵孔几种产品">{Number(detail.moldBlockedProducts) || 0}</Descriptions.Item>
            <Descriptions.Item label="是否使用机械臂">{detail.robotArm || '—'}</Descriptions.Item>
            <Descriptions.Item label="备注">{detail.remark || '—'}</Descriptions.Item>
            <Descriptions.Item label="异常情况">{detail.abnormality || '无'}</Descriptions.Item>
            <Descriptions.Item label="异常时间起">{fmtDateTime(detail.abnormalStart)}</Descriptions.Item>
            <Descriptions.Item label="异常时间止">{fmtDateTime(detail.abnormalEnd)}</Descriptions.Item>
            <Descriptions.Item label="出模总次数">{Number(detail.totalMoldShots) || 0}</Descriptions.Item>
            <Descriptions.Item label="工单码">{detail.workOrderCode || '—'}</Descriptions.Item>
            <Descriptions.Item label="物料标签拍照">
              {detail.materialTagPhoto
                ? <AntImage src={detail.materialTagPhoto} width={220} style={{ borderRadius: 8 }} />
                : '未上传'}
            </Descriptions.Item>
            <Descriptions.Item label="物料照片">
              {detail.materialPhoto
                ? <AntImage src={detail.materialPhoto} width={220} style={{ borderRadius: 8 }} />
                : '未上传'}
            </Descriptions.Item>
            <Descriptions.Item label="产品编码起始标贴号">
              {detail.labelPhoto
                ? <AntImage src={detail.labelPhoto} width={220} style={{ borderRadius: 8 }} />
                : '未上传'}
            </Descriptions.Item>
            <Descriptions.Item label="状态">
              <Tag color={detail.status === '已提交' ? 'green' : 'orange'}>{detail.status || '—'}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="提交时间">{fmtDateTime(detail.submittedAt)}</Descriptions.Item>
            <Descriptions.Item label="最后更新">{fmtDateTime(detail.updatedAt)}</Descriptions.Item>
          </Descriptions>
        )}
        {detailLoading && <div style={{ color: '#8a94a8', marginTop: 10 }}>正在加载详情…</div>}
      </Drawer>
    </div>
  );
}