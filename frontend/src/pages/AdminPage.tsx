import React, { useEffect, useMemo, useState } from 'react';
import {
  Button, Table, Tag, Space, Input, Select, Modal, Form, Switch, DatePicker,
  Popconfirm, message, Empty, Spin, Tooltip, Badge,
} from 'antd';
import {
  PlusOutlined, EditOutlined, KeyOutlined, DeleteOutlined, ReloadOutlined,
  SearchOutlined, TeamOutlined, SafetyCertificateOutlined, SettingOutlined,
  FileSearchOutlined, SyncOutlined, CalendarOutlined, DatabaseOutlined,
  CheckCircleFilled, MinusCircleOutlined, CrownOutlined, ToolOutlined,
  ApiOutlined, LinkOutlined, CloudDownloadOutlined, UserOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAuth, ROLE_LABEL } from '../auth';
import './admin.css';

interface AdminUser {
  id: number;
  username: string;
  displayName: string;
  role: string;
  department: string;
  status: number;
  createdAt: string;
  updatedAt: string;
}

interface Overview {
  totalUsers: number;
  activeUsers: number;
  roleCounts: Record<string, number>;
  archiveCount: number;
  orderCount: number;
  pendingOrders: number;
  inProgressOrders: number;
  businessDate: string;
  attendanceMonth: string;
  integrations: Record<string, { configured: boolean; label: string }>;
}

interface AuditRow {
  id: number;
  username: string;
  action: string;
  resource: string;
  resourceId: string;
  detail: string;
  createdAt: string;
}

interface SyncRow {
  id: number;
  source: string;
  direction: string;
  status: string;
  totalCount: number;
  successCount: number;
  message: string;
  startedAt: string;
}

interface FeishuView {
  viewId: string;
  viewName: string;
  viewType: string;
  recordCount: number;
  syncedAt?: string;
}

interface FeishuConfig {
  appId: string;
  appSecretConfigured: boolean;
  appToken: string;
  tableId: string;
  tableName: string;
  configured: boolean;
  recordCount: number;
  views?: FeishuView[];
  lastSyncAt: string;
  lastSyncCount: string;
  lastSyncMessage: string;
  lastSyncStatus: string;
}

interface FeishuRecords {
  total: number;
  columns: string[];
  rows: { recordId: string; fields: Record<string, any> }[];
}

interface FeishuTableOption { tableId: string; name: string }

interface HubEmployee {
  identityKey: string;
  displayName: string;
  department: string;
  title: string;
  globalRole: string;
  role: string | null;
  roleLabel: string;
  standingDeveloper: boolean;
  standingGrant: boolean;
  status: string;
  active: boolean;
  lastLoginAt: string;
  updatedAt: string;
}

interface HubSummary {
  total: number;
  active: number;
  lastSyncAt: string;
  employeeLastSyncAt: string;
  employeeLastSyncMessage: string;
  lastReportedAt: string;
  lastReportAccepted: string;
}

const GLOBAL_ROLE_LABEL: Record<string, string> = {
  platform_admin_super: '平台超级管理员',
  platform_admin_onlyview: '平台只读观察员',
  platform_developer: '平台开发者',
  platform_admin: '平台管理员',
};

const HUB_ROLE_OPTIONS = ['SUPERVISOR', 'STAT', 'MANAGER', 'ADMIN', 'EMPLOYEE', 'VIEWER'];

type TabKey = 'users' | 'roles' | 'settings' | 'logs' | 'feishu' | 'hub';

const ROLE_CARDS = [
  {
    role: 'SUPERVISOR',
    title: '车间主管',
    icon: <CrownOutlined />,
    desc: '负责排产编制与现场计划把控，可查看生产计划、报表与基础档案。',
    perms: ['工作台', '生产报表', '生产计划', '排产编制', '基础档案'],
  },
  {
    role: 'STAT',
    title: '车间统计',
    icon: <ToolOutlined />,
    desc: '负责日常数据录入与核对，覆盖考勤、工单、报工记录与生产报表。',
    perms: ['工作台', '生产报表', '报工记录', '注塑车间工作明细', '考勤管理', '工单管理', '生产计划', '基础档案'],
  },
  {
    role: 'MANAGER',
    title: '管理员',
    icon: <TeamOutlined />,
    desc: '负责 PC 端注塑报工管理，查看、筛选、导出和删除员工提交的注塑报工记录。',
    perms: ['注塑报工管理', '查看详情', '导出明细', '删除记录'],
  },
  {
    role: 'EMPLOYEE',
    title: '车间员工',
    icon: <UserOutlined />,
    desc: '移动端进行注塑报工，支持物料标签扫码、物料照片上传、次品与异常登记，可保存草稿或提交。',
    perms: ['注塑报工', '保存草稿', '提交报工', '查看本人报工记录'],
  },
  {
    role: 'ADMIN',
    title: '系统管理员',
    icon: <SafetyCertificateOutlined />,
    desc: '拥有全部业务模块权限，并负责账号、角色、系统参数与操作日志管理。',
    perms: ['全部业务模块', '用户与角色管理', '系统参数设置', '操作日志审计'],
  },
];

const PERMISSION_MATRIX = [
  { module: '工作台', SUPERVISOR: true, STAT: true, ADMIN: true, EMPLOYEE: false },
  { module: '注塑报工（员工端）', SUPERVISOR: false, STAT: false, ADMIN: true, EMPLOYEE: true },
  { module: '生产报表', SUPERVISOR: true, STAT: true, ADMIN: true, EMPLOYEE: false },
  { module: '报工记录', SUPERVISOR: false, STAT: true, ADMIN: true, EMPLOYEE: false },
  { module: '注塑报工管理 / 注塑车间工作明细', SUPERVISOR: false, STAT: true, MANAGER: true, ADMIN: true, EMPLOYEE: false },
  { module: '考勤管理', SUPERVISOR: false, STAT: true, ADMIN: true, EMPLOYEE: false },
  { module: '工单管理', SUPERVISOR: false, STAT: true, ADMIN: true, EMPLOYEE: false },
  { module: '生产计划', SUPERVISOR: true, STAT: true, ADMIN: true, EMPLOYEE: false },
  { module: '排产编制', SUPERVISOR: true, STAT: false, ADMIN: true, EMPLOYEE: false },
  { module: '基础档案', SUPERVISOR: true, STAT: true, ADMIN: true, EMPLOYEE: false },
  { module: '系统管理', SUPERVISOR: false, STAT: false, ADMIN: true, EMPLOYEE: false },
];

const feishuCellText = (v: any): string => {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(feishuCellText).filter(Boolean).join('、');
  if (typeof v === 'object') {
    if (typeof v.text === 'string') return v.text;
    if (typeof v.name === 'string') return v.name;
    if (typeof v.value === 'string' || typeof v.value === 'number') return String(v.value);
    if (typeof v.link === 'string') return v.link;
    return JSON.stringify(v);
  }
  if (typeof v === 'number' && v > 1000000000000) {
    const d = dayjs(v);
    if (d.isValid()) return d.format('YYYY-MM-DD');
  }
  return String(v);
};

export default function AdminPage() {
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState<TabKey>('users');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncRow[]>([]);
  const [settings, setSettings] = useState({ businessDate: '', attendanceMonth: '' });
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [logTab, setLogTab] = useState<'audit' | 'sync'>('audit');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const [resetUser, setResetUser] = useState<AdminUser | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [resetting, setResetting] = useState(false);

  const [businessDate, setBusinessDate] = useState<any>(null);
  const [attendanceMonth, setAttendanceMonth] = useState<any>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);

  const [feishuConfig, setFeishuConfig] = useState<FeishuConfig | null>(null);
  const [feishuForm, setFeishuForm] = useState({ appId: '', appSecret: '', appToken: '', tableId: '', tableName: '注塑工作明细' });
  const [feishuTables, setFeishuTables] = useState<FeishuTableOption[]>([]);
  const [feishuViews, setFeishuViews] = useState<FeishuView[]>([]);
  const [feishuViewId, setFeishuViewId] = useState('');
  const [feishuRecords, setFeishuRecords] = useState<FeishuRecords>({ total: 0, columns: [], rows: [] });
  const [feishuLoading, setFeishuLoading] = useState(false);
  const [feishuTablesLoading, setFeishuTablesLoading] = useState(false);
  const [feishuSaving, setFeishuSaving] = useState(false);
  const [feishuTesting, setFeishuTesting] = useState(false);
  const [feishuSyncing, setFeishuSyncing] = useState(false);
  const [feishuKeyword, setFeishuKeyword] = useState('');

  const [hubEmployees, setHubEmployees] = useState<HubEmployee[]>([]);
  const [hubSummary, setHubSummary] = useState<HubSummary | null>(null);
  const [hubSyncing, setHubSyncing] = useState(false);
  const [hubReporting, setHubReporting] = useState(false);
  const [hubRoleSaving, setHubRoleSaving] = useState('');

  const loadHub = async () => {
    const [emps, sum] = await Promise.all([
      api.get<HubEmployee[]>('/admin/integration-identities'),
      api.get<HubSummary>('/admin/integration-identities/summary'),
    ]);
    setHubEmployees(emps || []);
    setHubSummary(sum || null);
  };

  const syncHubEmployees = async () => {
    setHubSyncing(true);
    try {
      const res = await api.post<any>('/admin/integration-identities/sync');
      const emp = res?.feishuEmployees;
      message.success(emp?.message || `已从集成中心拉取 ${res?.accounts ?? 0} 位飞书员工`);
      await loadHub();
    } finally {
      setHubSyncing(false);
    }
  };

  const reportHubRoles = async () => {
    setHubReporting(true);
    try {
      const res = await api.post<any>('/admin/integration-identities/report');
      message.success(`角色快照已重新回传，集成中心接收 ${res?.accepted ?? 0} 条`);
      await loadHub();
    } finally {
      setHubReporting(false);
    }
  };

  const changeHubRole = async (identityKey: string, role: string) => {
    setHubRoleSaving(identityKey);
    try {
      const res = await api.put<any>('/admin/integration-identities/role', { identityKey, role });
      message.success(`已设为「${ROLE_LABEL[role] || role}」并回传集成中心（accepted ${res?.accepted ?? 0}）`);
      await loadHub();
    } finally {
      setHubRoleSaving('');
    }
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ov, us, set, al, sl, fc, fr] = await Promise.all([
        api.get<Overview>('/admin/overview'),
        api.get<AdminUser[]>('/admin/users'),
        api.get<{ businessDate: string; attendanceMonth: string }>('/admin/settings'),
        api.get<AuditRow[]>('/admin/audit-logs'),
        api.get<SyncRow[]>('/admin/sync-logs'),
        api.get<FeishuConfig>('/admin/feishu/config'),
        api.get<FeishuRecords>('/admin/feishu/records', { params: { limit: 500 } }),
      ]);
      setOverview(ov);
      setUsers(us || []);
      setSettings(set || { businessDate: '', attendanceMonth: '' });
      setBusinessDate(set?.businessDate ? dayjs(set.businessDate) : null);
      setAttendanceMonth(set?.attendanceMonth ? dayjs(`${set.attendanceMonth}-01`) : null);
      setAuditLogs(al || []);
      setSyncLogs(sl || []);
      setFeishuConfig(fc);
      setFeishuViews(fc?.views || []);
      setFeishuForm({
        appId: fc?.appId || '',
        appSecret: '',
        appToken: fc?.appToken || '',
        tableId: fc?.tableId || '',
        tableName: fc?.tableName || '注塑工作明细',
      });
      setFeishuRecords(fr || { total: 0, columns: [], rows: [] });
      await loadHub().catch(() => undefined);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadAll(); }, []);

  const filteredUsers = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return users;
    return users.filter((u) => [u.displayName, u.username, u.department, ROLE_LABEL[u.role] || u.role]
      .some((v) => String(v || '').toLowerCase().includes(kw)));
  }, [users, keyword]);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ role: 'STAT', status: 1 });
    setModalOpen(true);
  };

  const openEdit = (u: AdminUser) => {
    setEditing(u);
    form.resetFields();
    form.setFieldsValue({
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      department: u.department,
      status: u.status === 1,
    });
    setModalOpen(true);
  };

  const submitUser = async () => {
    const values = await form.validateFields();
    const payload = {
      username: values.username,
      displayName: values.displayName,
      role: values.role,
      department: values.department || '',
      status: values.status ? 1 : 0,
      ...(values.password ? { password: values.password } : {}),
    };
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/admin/users/${editing.id}`, payload);
        message.success('用户信息已更新');
      } else {
        await api.post('/admin/users', payload);
        message.success('用户已创建');
      }
      setModalOpen(false);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (u: AdminUser, checked: boolean) => {
    try {
      await api.patch(`/admin/users/${u.id}/status`, { status: checked ? 1 : 0 });
      message.success(checked ? `已启用 ${u.displayName}` : `已停用 ${u.displayName}`);
      await loadAll();
    } catch {
      // 错误提示由请求拦截器处理
    }
  };

  const removeUser = async (u: AdminUser) => {
    await api.delete(`/admin/users/${u.id}`);
    message.success(`已删除 ${u.displayName}`);
    await loadAll();
  };

  const openReset = (u: AdminUser) => {
    setResetUser(u);
    setResetPwd('');
  };

  const submitReset = async () => {
    if (!resetUser) return;
    if (resetPwd.length < 6) {
      message.warning('新密码长度不能少于 6 位');
      return;
    }
    setResetting(true);
    try {
      await api.post(`/admin/users/${resetUser.id}/reset-password`, { password: resetPwd });
      message.success(`已重置 ${resetUser.displayName} 的密码`);
      setResetUser(null);
      setResetPwd('');
      await loadAll();
    } finally {
      setResetting(false);
    }
  };

  const saveSettings = async () => {
    if (!businessDate) return message.warning('请选择业务日期');
    if (!attendanceMonth) return message.warning('请选择考勤月份');
    setSettingsSaving(true);
    try {
      await api.put('/admin/settings', {
        businessDate: businessDate.format('YYYY-MM-DD'),
        attendanceMonth: attendanceMonth.format('YYYY-MM'),
      });
      message.success('系统参数已保存，业务日期已生效');
      await loadAll();
    } finally {
      setSettingsSaving(false);
    }
  };

  const feishuPayload = () => ({
    appId: feishuForm.appId.trim(),
    appSecret: feishuForm.appSecret.trim(),
    appToken: feishuForm.appToken.trim(),
    tableId: feishuForm.tableId || '',
    tableName: feishuForm.tableName.trim() || '注塑工作明细',
  });

  const loadFeishuTables = async (silent = false) => {
    if (!feishuForm.appId.trim()) { message.warning('请先填写飞书 App ID'); return []; }
    if (!feishuForm.appToken.trim()) { message.warning('请粘贴多维表格链接或 app_token'); return []; }
    if (!feishuForm.appSecret.trim() && !feishuConfig?.appSecretConfigured) { message.warning('请填写飞书 App Secret'); return []; }
    setFeishuTablesLoading(true);
    try {
      const list = await api.post<FeishuTableOption[]>('/admin/feishu/tables', feishuPayload());
      setFeishuTables(list || []);
      if (list?.length) {
        const target = list.find((t) => t.tableId === feishuForm.tableId)
          || list.find((t) => t.name === feishuForm.tableName)
          || list.find((t) => t.name.includes(feishuForm.tableName))
          || list[0];
        setFeishuForm((f) => ({ ...f, tableId: target.tableId, tableName: target.name }));
        if (!silent) message.success(`读取到 ${list.length} 张数据表，已选择「${target.name}」`);
      } else if (!silent) {
        message.warning('该多维表格下没有读取到数据表');
      }
      return list || [];
    } catch {
      return [];
    } finally {
      setFeishuTablesLoading(false);
    }
  };

  const pickFeishuTable = (tableId: string) => {
    const t = feishuTables.find((x) => x.tableId === tableId);
    setFeishuForm((f) => ({ ...f, tableId, tableName: t?.name || f.tableName }));
  };

  const testFeishu = async () => {
    if (!feishuForm.appId.trim()) { message.warning('请先填写飞书 App ID'); return; }
    if (!feishuForm.appSecret.trim() && !feishuConfig?.appSecretConfigured) { message.warning('请填写飞书 App Secret'); return; }
    setFeishuTesting(true);
    try {
      const res = await api.post<any>('/admin/feishu/test', feishuPayload());
      if (res?.tables?.length) {
        setFeishuTables(res.tables);
        const target = res.tables.find((t: FeishuTableOption) => t.tableId === feishuForm.tableId)
          || res.tables.find((t: FeishuTableOption) => t.name === feishuForm.tableName)
          || res.tables.find((t: FeishuTableOption) => t.name.includes(feishuForm.tableName))
          || res.tables[0];
        setFeishuForm((f) => ({ ...f, tableId: target.tableId, tableName: target.name }));
        message.success(`飞书连接成功，读取到 ${res.tables.length} 张数据表`);
      } else {
        message.success('飞书应用凭证有效');
      }
    } finally {
      setFeishuTesting(false);
    }
  };

  const saveFeishu = async (silent = false) => {
    if (!feishuForm.appId.trim()) { message.warning('请填写飞书 App ID'); return null; }
    if (!feishuForm.appSecret.trim() && !feishuConfig?.appSecretConfigured) { message.warning('请填写飞书 App Secret'); return null; }
    if (!feishuForm.appToken.trim()) { message.warning('请粘贴多维表格链接或 app_token'); return null; }
    setFeishuSaving(true);
    try {
      const cfg = await api.put<FeishuConfig>('/admin/feishu/config', feishuPayload());
      setFeishuConfig(cfg);
      setFeishuForm((f) => ({
        ...f,
        appSecret: '',
        appId: cfg.appId || f.appId,
        appToken: cfg.appToken || f.appToken,
        tableId: cfg.tableId || f.tableId,
        tableName: cfg.tableName || f.tableName,
      }));
      if (!silent) message.success('飞书配置已保存');
      return cfg;
    } finally {
      setFeishuSaving(false);
    }
  };

  const syncFeishu = async () => {
    setFeishuSyncing(true);
    try {
      const cfg = await saveFeishu(true);
      if (!cfg) return;
      const res = await api.post<any>('/admin/feishu/sync', {
        tableId: feishuForm.tableId || cfg.tableId,
        tableName: feishuForm.tableName || cfg.tableName,
      });
      message.success(res?.message || '飞书多维表格全部视图读取完成');
      setFeishuKeyword('');
      setFeishuViewId('');
      await loadAll();
    } finally {
      setFeishuSyncing(false);
    }
  };

  const searchFeishuRecords = async (val = feishuKeyword, viewId = feishuViewId) => {
    setFeishuLoading(true);
    try {
      const res = await api.get<FeishuRecords>('/admin/feishu/records', {
        params: { limit: 500, keyword: val || undefined, viewId: viewId || undefined },
      });
      setFeishuRecords(res || { total: 0, columns: [], rows: [] });
    } finally {
      setFeishuLoading(false);
    }
  };

  const feishuColumns = useMemo(() => [
    {
      title: '#', key: '__idx', width: 56, fixed: 'left' as const,
      render: (_: any, __: any, idx: number) => <span className="admin-muted">{idx + 1}</span>,
    },
    ...feishuRecords.columns.map((c) => ({
      title: c,
      key: c,
      width: 150,
      render: (_: any, row: { recordId: string; fields: Record<string, any> }) => {
        const text = feishuCellText(row.fields?.[c]);
        return <span className="admin-feishu-cell" title={text}>{text || <i className="admin-muted">—</i>}</span>;
      },
    })),
  ], [feishuRecords]);

  const tabs: { key: TabKey; label: string; icon: React.ReactNode; count?: number }[] = [
    { key: 'users', label: '用户管理', icon: <TeamOutlined />, count: users.length },
    { key: 'hub', label: '飞书员工', icon: <UserOutlined />, count: hubEmployees.length },
    { key: 'roles', label: '角色权限', icon: <SafetyCertificateOutlined /> },
    { key: 'settings', label: '系统参数', icon: <SettingOutlined /> },
    { key: 'feishu', label: '飞书集成', icon: <ApiOutlined />, count: feishuRecords.total || undefined },
    { key: 'logs', label: '操作日志', icon: <FileSearchOutlined />, count: auditLogs.length },
  ];

  return (
    <div className="page-shell admin-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">系统管理</h1>
          <div className="page-sub">账号与角色、系统参数、数据同步与操作日志，集中管理整套车间系统</div>
        </div>
        <Space wrap>
          <Tag className="admin-env-tag"><Badge status="processing" color="#6366f1" /> 管理员工作台</Tag>
          <Button icon={<ReloadOutlined />} onClick={loadAll} loading={loading}>刷新</Button>
        </Space>
      </div>

      <div className="admin-overview">
        <div className="admin-ov-card">
          <div className="admin-ov-icon indigo"><TeamOutlined /></div>
          <div className="admin-ov-body">
            <div className="admin-ov-label">系统账号</div>
            <div className="admin-ov-value">{overview?.activeUsers ?? '-'} <span>/ {overview?.totalUsers ?? '-'} 个启用</span></div>
            <div className="admin-ov-foot">
              {['SUPERVISOR', 'STAT', 'ADMIN'].map((r) => (
                <span key={r}>{ROLE_LABEL[r]} {overview?.roleCounts?.[r] ?? 0}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="admin-ov-card">
          <div className="admin-ov-icon violet"><DatabaseOutlined /></div>
          <div className="admin-ov-body">
            <div className="admin-ov-label">业务数据</div>
            <div className="admin-ov-value">{overview?.orderCount ?? '-'} <span>张工单 · {overview?.archiveCount ?? '-'} 条档案</span></div>
            <div className="admin-ov-foot">
              <span>待开工 {overview?.pendingOrders ?? 0}</span>
              <span>生产中 {overview?.inProgressOrders ?? 0}</span>
            </div>
          </div>
        </div>
        <div className="admin-ov-card">
          <div className="admin-ov-icon sky"><CalendarOutlined /></div>
          <div className="admin-ov-body">
            <div className="admin-ov-label">当前业务期间</div>
            <div className="admin-ov-value admin-ov-date">{overview?.businessDate ?? '-'}</div>
            <div className="admin-ov-foot"><span>考勤月份 {overview?.attendanceMonth ?? '-'}</span></div>
          </div>
        </div>
        <div className="admin-ov-card">
          <div className="admin-ov-icon emerald"><SyncOutlined /></div>
          <div className="admin-ov-body">
            <div className="admin-ov-label">系统连接</div>
            <div className="admin-ov-foot admin-ov-links">
              {overview ? Object.entries(overview.integrations).map(([key, it]) => (
                <span key={key} className={it.configured ? 'ok' : 'off'}>
                  {it.configured ? <CheckCircleFilled /> : <MinusCircleOutlined />} {it.label}
                </span>
              )) : <span>加载中…</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="admin-tabs">
        {tabs.map((t) => (
          <button key={t.key} type="button" className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
            {t.icon}<span>{t.label}</span>{t.count !== undefined && <em>{t.count}</em>}
          </button>
        ))}
      </div>

      <Spin spinning={loading}>
        {tab === 'users' && (
          <div className="admin-panel">
            <div className="admin-panel-head">
              <div>
                <h2>用户账号</h2>
                <p>可新增账号、分配角色、停用离职人员或重置登录密码；密码统一加密存储</p>
              </div>
              <Space wrap>
                <Input
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder="搜索姓名 / 用户名 / 部门"
                  style={{ width: 230 }}
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
                <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新增用户</Button>
              </Space>
            </div>
            <Table
              rowKey="id"
              size="middle"
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              dataSource={filteredUsers}
              locale={{ emptyText: <Empty description="暂无匹配用户" /> }}
              columns={[
                {
                  title: '用户',
                  dataIndex: 'displayName',
                  render: (_: any, u: AdminUser) => (
                    <div className="admin-user-cell">
                      <span className={`admin-avatar role-${u.role}`}>{u.displayName.slice(0, 1)}</span>
                      <div>
                        <b>{u.displayName}{u.username === currentUser?.username && <em className="admin-self">当前登录</em>}</b>
                        <span>@{u.username}</span>
                      </div>
                    </div>
                  ),
                },
                {
                  title: '角色',
                  dataIndex: 'role',
                  width: 130,
                  render: (v: string) => <span className={`admin-role role-${v}`}>{ROLE_LABEL[v] || v}</span>,
                },
                { title: '部门', dataIndex: 'department', width: 140, render: (v: string) => v || '—' },
                {
                  title: '状态',
                  dataIndex: 'status',
                  width: 110,
                  render: (v: number, u: AdminUser) => (
                    <Switch
                      size="small"
                      checked={v === 1}
                      disabled={u.username === currentUser?.username}
                      checkedChildren="启用"
                      unCheckedChildren="停用"
                      onChange={(checked) => toggleStatus(u, checked)}
                    />
                  ),
                },
                { title: '最近更新', dataIndex: 'updatedAt', width: 150, render: (v: string) => <span className="admin-muted">{v || '—'}</span> },
                {
                  title: '操作',
                  key: 'actions',
                  width: 210,
                  render: (_: any, u: AdminUser) => (
                    <Space size={2}>
                      <Button size="small" type="text" icon={<EditOutlined />} onClick={() => openEdit(u)}>编辑</Button>
                      <Tooltip title="重置登录密码">
                        <Button size="small" type="text" icon={<KeyOutlined />} onClick={() => openReset(u)}>重置密码</Button>
                      </Tooltip>
                      <Popconfirm
                        title={`删除用户 ${u.displayName}？`}
                        description="删除后该账号将无法登录，操作不可恢复"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => removeUser(u)}
                        disabled={u.username === currentUser?.username}
                      >
                        <Button size="small" type="text" danger icon={<DeleteOutlined />} disabled={u.username === currentUser?.username}>删除</Button>
                      </Popconfirm>
                    </Space>
                  ),
                },
              ]}
            />
          </div>
        )}

        {tab === 'hub' && (
          <div className="admin-panel">
            <div className="admin-panel-head">
              <div>
                <h2>飞书员工（集成中心）</h2>
                <p>
                  集成中心每日 24:00 从飞书同步组织成员，本系统按应用授权拉取与本应用相关的飞书员工
                  （应用授权成员 + 管理员/观察者 + 已停用/离职账号），自动写入「基础档案 → 人员档案」，每日 02:00 自动同步。
                </p>
              </div>
              <Space wrap>
                <Button type="primary" icon={<CloudDownloadOutlined />} loading={hubSyncing} onClick={syncHubEmployees}>
                  从集成中心拉取飞书员工
                </Button>
                <Button icon={<SyncOutlined />} loading={hubReporting} onClick={reportHubRoles}>
                  重新回传角色
                </Button>
              </Space>
            </div>
            <div className="admin-feishu-meta" style={{ marginBottom: 12, display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 13 }}>
              <span>平台员工账号：<b>{hubSummary?.total ?? hubEmployees.length}</b> 个（启用 {hubSummary?.active ?? hubEmployees.filter((e) => e.active).length}）</span>
              <span>上次拉取飞书员工：<b>{hubSummary?.employeeLastSyncAt || '—'}</b></span>
              <span>上次角色回传：<b>{hubSummary?.lastReportedAt || '—'}</b>{hubSummary?.lastReportAccepted ? `（accepted ${hubSummary.lastReportAccepted}）` : ''}</span>
            </div>
            <Table
              rowKey="identityKey"
              size="middle"
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              dataSource={hubEmployees}
              locale={{ emptyText: <Empty description="暂无飞书员工，点击右上角「从集成中心拉取飞书员工」" /> }}
              columns={[
                {
                  title: '飞书员工',
                  dataIndex: 'displayName',
                  render: (_: any, e: HubEmployee) => (
                    <div className="admin-user-cell">
                      <span className="admin-avatar role-EMPLOYEE">{(e.displayName || e.identityKey).slice(0, 1)}</span>
                      <div>
                        <b>{e.displayName || e.identityKey}</b>
                        <span>@{e.identityKey}</span>
                      </div>
                    </div>
                  ),
                },
                { title: '部门', dataIndex: 'department', width: 140, render: (v: string) => v || '—' },
                { title: '岗位', dataIndex: 'title', width: 130, render: (v: string) => v || '—' },
                {
                  title: '平台身份',
                  dataIndex: 'globalRole',
                  width: 150,
                  render: (v: string, e: HubEmployee) => (
                    <Space size={4} wrap>
                      <span>{GLOBAL_ROLE_LABEL[v] || v || '—'}</span>
                      {e.standingDeveloper && <Tag color="purple">开发者</Tag>}
                      {e.standingGrant && <Tag color="blue">已授权</Tag>}
                    </Space>
                  ),
                },
                {
                  title: '应用内角色',
                  dataIndex: 'role',
                  width: 160,
                  render: (v: string | null, e: HubEmployee) => (
                    <Select
                      size="small"
                      style={{ width: 132 }}
                      value={v || undefined}
                      placeholder="未分配"
                      disabled={!e.active || hubRoleSaving === e.identityKey}
                      loading={hubRoleSaving === e.identityKey}
                      options={HUB_ROLE_OPTIONS.map((r) => ({ value: r, label: ROLE_LABEL[r] || r }))}
                      onChange={(role) => changeHubRole(e.identityKey, role)}
                    />
                  ),
                },
                {
                  title: '状态',
                  dataIndex: 'status',
                  width: 96,
                  render: (v: string, e: HubEmployee) => (
                    <Tag color={e.active ? 'green' : 'red'}>{e.active ? '在职' : (v === 'inactive' ? '已停用' : v || '停用')}</Tag>
                  ),
                },
                { title: '最近登录', dataIndex: 'lastLoginAt', width: 150, render: (v: string) => <span className="admin-muted">{v || '—'}</span> },
                { title: '同步时间', dataIndex: 'updatedAt', width: 150, render: (v: string) => <span className="admin-muted">{v || '—'}</span> },
              ]}
            />
          </div>
        )}

        {tab === 'roles' && (
          <div className="admin-panel">
            <div className="admin-panel-head">
              <div>
                <h2>角色与权限</h2>
                <p>各角色按职责划分菜单与操作权限，管理员负责注塑报工管理，系统管理员拥有全部模块和系统管理能力</p>
              </div>
            </div>
            <div className="admin-role-grid">
              {ROLE_CARDS.map((r) => (
                <div key={r.role} className={`admin-role-card role-${r.role}`}>
                  <div className="admin-role-top">
                    <span className="admin-role-icon">{r.icon}</span>
                    <div>
                      <h3>{r.title}</h3>
                      <span>{overview?.roleCounts?.[r.role] ?? 0} 个账号</span>
                    </div>
                  </div>
                  <p>{r.desc}</p>
                  <div className="admin-role-perms">
                    {r.perms.map((p) => <span key={p}>{p}</span>)}
                  </div>
                </div>
              ))}
            </div>

            <div className="admin-matrix">
              <h3>功能权限对照</h3>
              <table>
                <thead>
                  <tr>
                    <th>功能模块</th>
                    <th>车间主管</th>
                    <th>车间统计</th>
                    <th>车间员工</th>
                    <th>管理员</th>
                    <th>系统管理员</th>
                  </tr>
                </thead>
                <tbody>
                  {PERMISSION_MATRIX.map((row: any) => (
                    <tr key={row.module}>
                      <td>{row.module}</td>
                      <td>{row.SUPERVISOR ? <CheckCircleFilled className="yes" /> : <MinusCircleOutlined className="no" />}</td>
                      <td>{row.STAT ? <CheckCircleFilled className="yes" /> : <MinusCircleOutlined className="no" />}</td>
                      <td>{row.EMPLOYEE ? <CheckCircleFilled className="yes" /> : <MinusCircleOutlined className="no" />}</td>
                      <td>{row.MANAGER ? <CheckCircleFilled className="yes" /> : <MinusCircleOutlined className="no" />}</td>
                      <td>{row.ADMIN ? <CheckCircleFilled className="yes" /> : <MinusCircleOutlined className="no" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="admin-settings-grid">
            <div className="admin-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>基础参数</h2>
                  <p>修改后会同步影响系统首页的业务日期、考勤默认月份及报表默认日期</p>
                </div>
              </div>
              <div className="admin-form-row">
                <label>
                  <span>业务日期</span>
                  <DatePicker
                    style={{ width: '100%' }}
                    value={businessDate}
                    onChange={(v) => setBusinessDate(v)}
                    format="YYYY-MM-DD"
                    allowClear={false}
                  />
                </label>
                <label>
                  <span>考勤月份</span>
                  <DatePicker
                    picker="month"
                    style={{ width: '100%' }}
                    value={attendanceMonth}
                    onChange={(v) => setAttendanceMonth(v)}
                    format="YYYY-MM"
                    allowClear={false}
                  />
                </label>
              </div>
              <div className="admin-settings-foot">
                <span className="admin-muted">当前保存值：业务日期 {settings.businessDate} · 考勤月份 {settings.attendanceMonth}</span>
                <Button type="primary" onClick={saveSettings} loading={settingsSaving}>保存参数</Button>
              </div>
            </div>

            <div className="admin-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>系统连接状态</h2>
                  <p>由服务端配置读取，仅展示当前接入情况</p>
                </div>
              </div>
              <div className="admin-integration-list">
                {overview ? Object.entries(overview.integrations).map(([key, it]) => (
                  <div key={key} className="admin-integration-item">
                    <span className={`admin-integration-dot ${it.configured ? 'ok' : 'off'}`} />
                    <div>
                      <b>{it.label}</b>
                      <span>{it.configured ? '已配置，可正常使用' : '未配置应用凭证，暂未启用'}</span>
                    </div>
                    <Tag color={it.configured ? 'success' : 'default'}>{it.configured ? '已连接' : '未配置'}</Tag>
                  </div>
                )) : <Empty description="加载中" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
              </div>
            </div>
          </div>
        )}

        {tab === 'feishu' && (
          <div className="admin-feishu-wrap">
            <div className="admin-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>飞书多维表格连接</h2>
                  <p>配置飞书自建应用凭证与多维表格链接，自动读取「注塑工作明细」下的全部视图；系统每 30 分钟会自动同步一次</p>
                </div>
                {feishuConfig?.configured
                  ? <Tag color="success" className="admin-feishu-tag">已配置</Tag>
                  : <Tag className="admin-feishu-tag">未配置</Tag>}
              </div>

              <div className={`admin-feishu-status ${feishuConfig?.configured ? 'ok' : 'off'}`}>
                {feishuConfig?.configured ? <CheckCircleFilled /> : <MinusCircleOutlined />}
                <div>
                  {feishuConfig?.configured
                    ? <><b>飞书连接已就绪</b><span>{feishuConfig.lastSyncAt ? `最近读取：${feishuConfig.lastSyncAt} · ${feishuConfig.lastSyncMessage || `共 ${feishuConfig.lastSyncCount || 0} 条`}` : '尚未读取数据，点击下方「立即读取数据」开始同步'}</span></>
                    : <><b>尚未配置飞书应用</b><span>填写 App ID、App Secret 和多维表格链接后即可读取飞书数据</span></>}
                </div>
              </div>

              <div className="admin-feishu-form">
                <label>
                  <span>飞书应用 App ID</span>
                  <Input
                    placeholder="如：cli_a8xxxxxxxxxxxx"
                    value={feishuForm.appId}
                    onChange={(e) => setFeishuForm((f) => ({ ...f, appId: e.target.value }))}
                    autoComplete="off"
                  />
                </label>
                <label>
                  <span>飞书应用 App Secret</span>
                  <Input.Password
                    placeholder={feishuConfig?.appSecretConfigured ? '已配置，留空保持不变' : '请输入飞书应用的 App Secret'}
                    value={feishuForm.appSecret}
                    onChange={(e) => setFeishuForm((f) => ({ ...f, appSecret: e.target.value }))}
                    autoComplete="new-password"
                  />
                </label>
                <label className="full">
                  <span>多维表格链接 / app_token</span>
                  <Space.Compact style={{ width: '100%' }}>
                    <Input
                      prefix={<LinkOutlined />}
                      placeholder="直接粘贴多维表格链接，或填写 app_token（如 XkP3b2xxxx）"
                      value={feishuForm.appToken}
                      onChange={(e) => setFeishuForm((f) => ({ ...f, appToken: e.target.value }))}
                      autoComplete="off"
                    />
                    <Button onClick={() => loadFeishuTables()} loading={feishuTablesLoading}>获取数据表</Button>
                  </Space.Compact>
                </label>
                <label>
                  <span>目标数据表</span>
                  <Select
                    style={{ width: '100%' }}
                    showSearch
                    allowClear
                    placeholder="获取数据表后选择，默认自动匹配「注塑工作明细」"
                    value={feishuForm.tableId || undefined}
                    onChange={(v) => pickFeishuTable(v || '')}
                    options={feishuTables.map((t) => ({ value: t.tableId, label: t.name }))}
                    notFoundContent="请先点击上方「获取数据表」"
                    optionFilterProp="label"
                  />
                </label>
                <label>
                  <span>自动匹配表名</span>
                  <Input
                    placeholder="注塑工作明细"
                    value={feishuForm.tableName}
                    onChange={(e) => setFeishuForm((f) => ({ ...f, tableName: e.target.value }))}
                  />
                </label>
              </div>

              <div className="admin-feishu-actions">
                <Button onClick={() => saveFeishu()} loading={feishuSaving}>保存配置</Button>
                <Button onClick={testFeishu} loading={feishuTesting}>测试连接</Button>
                <Button type="primary" icon={<CloudDownloadOutlined />} onClick={syncFeishu} loading={feishuSyncing}>
                  立即读取全部视图
                </Button>
              </div>

              {feishuViews.length > 0 && (
                <div className="admin-feishu-tips">
                  <b>已同步视图（{feishuViews.length} 个）</b>
                  <Space wrap size={6}>
                    {feishuViews.map((v) => (
                      <Tag key={v.viewId}>{v.viewName} · {v.recordCount} 条</Tag>
                    ))}
                  </Space>
                </div>
              )}

              <div className="admin-feishu-tips">
                <b>接入步骤</b>
                <span>1. 在飞书开放平台创建企业自建应用，并开通「多维表格」读取权限（bitable:app:readonly 或 bitable:app）。</span>
                <span>2. 将飞书应用添加为该多维表格的协作者（至少可阅读），否则会提示无权限。</span>
                <span>3. 复制多维表格链接粘贴到上方，点击「获取数据表」，选择「注塑工作明细」。</span>
                <span>4. 点击「测试连接」确认凭证可用，再点击「立即读取全部视图」同步到本系统。</span>
              </div>
            </div>

            <div className="admin-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>注塑工作明细 · 数据预览</h2>
                  <p>
                    共读取 <b>{feishuRecords.total}</b> 条记录
                    {feishuConfig?.tableName ? ` · 来源表：${feishuConfig.tableName}` : ''}
                    {feishuConfig?.lastSyncAt ? ` · 最近读取：${feishuConfig.lastSyncAt}` : ''}
                  </p>
                </div>
                <Space wrap>
                  {feishuViews.length > 0 && (
                    <Select
                      style={{ width: 200 }}
                      allowClear
                      placeholder="按视图筛选"
                      value={feishuViewId || undefined}
                      onChange={(v) => { const id = v || ''; setFeishuViewId(id); searchFeishuRecords(feishuKeyword, id); }}
                      options={feishuViews.map((v) => ({ value: v.viewId, label: `${v.viewName}（${v.recordCount}）` }))}
                    />
                  )}
                  <Input.Search
                    allowClear
                    placeholder="搜索记录内容"
                    style={{ width: 220 }}
                    value={feishuKeyword}
                    onChange={(e) => setFeishuKeyword(e.target.value)}
                    onSearch={(v) => searchFeishuRecords(v)}
                  />
                  <Button icon={<SyncOutlined spin={feishuLoading} />} onClick={() => searchFeishuRecords(feishuKeyword)}>刷新预览</Button>
                </Space>
              </div>
              {feishuRecords.columns.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={feishuConfig?.configured ? '尚未读取飞书数据，点击上方「立即读取数据」' : '完成上方配置并点击「立即读取数据」后，这里会展示注塑报工明细'}
                />
              ) : (
                <Table
                  rowKey="recordId"
                  size="middle"
                  loading={feishuLoading}
                  dataSource={feishuRecords.rows}
                  columns={feishuColumns as any}
                  scroll={{ x: Math.max(1100, feishuRecords.columns.length * 150 + 56) }}
                  pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (t) => `共 ${t} 条` }}
                />
              )}
            </div>
          </div>
        )}

        {tab === 'logs' && (
          <div className="admin-panel">
            <div className="admin-panel-head">
              <div>
                <h2>日志审计</h2>
                <p>记录管理员对账号与系统参数的关键操作，以及系统数据同步情况</p>
              </div>
              <div className="admin-log-switch">
                <button type="button" className={logTab === 'audit' ? 'active' : ''} onClick={() => setLogTab('audit')}>
                  操作日志 <em>{auditLogs.length}</em>
                </button>
                <button type="button" className={logTab === 'sync' ? 'active' : ''} onClick={() => setLogTab('sync')}>
                  同步记录 <em>{syncLogs.length}</em>
                </button>
              </div>
            </div>
            {logTab === 'audit' ? (
              <Table
                rowKey="id"
                size="middle"
                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                dataSource={auditLogs}
                locale={{ emptyText: <Empty description="暂无管理员操作日志" /> }}
                columns={[
                  { title: '时间', dataIndex: 'createdAt', width: 160, render: (v: string) => <span className="admin-muted">{v}</span> },
                  { title: '操作人', dataIndex: 'username', width: 120, render: (v: string) => <b>{v}</b> },
                  { title: '动作', dataIndex: 'action', width: 130, render: (v: string) => <span className="admin-action-tag">{v}</span> },
                  { title: '对象', dataIndex: 'resource', width: 100 },
                  { title: '详情', dataIndex: 'detail' },
                ]}
              />
            ) : (
              <Table
                rowKey="id"
                size="middle"
                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                dataSource={syncLogs}
                locale={{ emptyText: <Empty description="暂无同步记录" /> }}
                columns={[
                  { title: '开始时间', dataIndex: 'startedAt', width: 180, render: (v: string) => <span className="admin-muted">{String(v || '').replace('T', ' ')}</span> },
                  { title: '来源', dataIndex: 'source', width: 150 },
                  { title: '方向', dataIndex: 'direction', width: 90 },
                  { title: '状态', dataIndex: 'status', width: 100, render: (v: string) => <Tag color={v === 'SUCCESS' ? 'success' : 'error'}>{v}</Tag> },
                  { title: '数量', width: 120, render: (_: any, r: SyncRow) => `${r.successCount ?? 0} / ${r.totalCount ?? 0}` },
                  { title: '说明', dataIndex: 'message' },
                ]}
              />
            )}
          </div>
        )}
      </Spin>

      <Modal
        open={modalOpen}
        title={editing ? `编辑用户 · ${editing.displayName}` : '新增用户'}
        onCancel={() => setModalOpen(false)}
        onOk={submitUser}
        okText={editing ? '保存修改' : '创建用户'}
        cancelText="取消"
        confirmLoading={saving}
        width={520}
        destroyOnClose
        rootClassName="admin-modal-root"
      >
        <Form form={form} layout="vertical" requiredMark={false} style={{ marginTop: 8 }}>
          <Form.Item name="username" label="用户名 / 登录账号" rules={[{ required: true, message: '请输入用户名' }, { pattern: /^[a-zA-Z0-9_.-]{2,32}$/, message: '2-32 位字母、数字、下划线、点或短横线' }]}>
            <Input placeholder="如：chenli" disabled={!!editing} autoComplete="off" />
          </Form.Item>
          <Form.Item name="displayName" label="姓名" rules={[{ required: true, message: '请输入姓名' }]}>
            <Input placeholder="如：陈丽" autoComplete="off" />
          </Form.Item>
          <div className="admin-form-2">
            <Form.Item name="role" label="角色" rules={[{ required: true, message: '请选择角色' }]}>
              <Select options={[
                { value: 'SUPERVISOR', label: '车间主管' },
                { value: 'STAT', label: '车间统计' },
                { value: 'MANAGER', label: '管理员' },
                { value: 'EMPLOYEE', label: '车间员工' },
                { value: 'ADMIN', label: '系统管理员' },
              ]} />
            </Form.Item>
            <Form.Item name="department" label="部门">
              <Input placeholder="如：生产部" />
            </Form.Item>
          </div>
          {!editing && (
            <Form.Item name="password" label="初始密码" rules={[{ required: true, message: '请输入初始密码' }, { min: 6, message: '密码长度不能少于 6 位' }]}>
              <Input.Password placeholder="至少 6 位" autoComplete="new-password" />
            </Form.Item>
          )}
          <Form.Item name="status" label="账号状态" valuePropName="checked">
            <Switch checkedChildren="启用" unCheckedChildren="停用" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={!!resetUser}
        title={`重置密码 · ${resetUser?.displayName || ''}`}
        onCancel={() => setResetUser(null)}
        onOk={submitReset}
        okText="确认重置"
        cancelText="取消"
        confirmLoading={resetting}
        width={420}
        destroyOnClose
        rootClassName="admin-modal-root"
      >
        <p className="admin-modal-tip">设置一个新的登录密码，保存后该用户需使用新密码重新登录。</p>
        <Input.Password
          size="large"
          placeholder="请输入新密码（至少 6 位）"
          value={resetPwd}
          onChange={(e) => setResetPwd(e.target.value)}
          autoComplete="new-password"
        />
      </Modal>
    </div>
  );
}