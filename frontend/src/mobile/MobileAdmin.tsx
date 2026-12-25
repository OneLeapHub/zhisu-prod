import React, { useEffect, useState } from 'react';
import {
  Spin, Modal, Form, Input, Select, Switch, DatePicker, Popconfirm, message, Empty,
} from 'antd';
import {
  ReloadOutlined, PlusOutlined, EditOutlined, KeyOutlined, DeleteOutlined,
  TeamOutlined, SettingOutlined, FileSearchOutlined, CalendarOutlined,
  CheckCircleFilled, MinusCircleOutlined, ApiOutlined, LinkOutlined, SyncOutlined, CloudDownloadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAuth, ROLE_LABEL } from '../auth';
import '../pages/admin.css';

interface AdminUser {
  id: number; username: string; displayName: string; role: string;
  department: string; status: number; updatedAt: string;
}
interface Overview {
  totalUsers: number; activeUsers: number; roleCounts: Record<string, number>;
  orderCount: number; archiveCount: number; businessDate: string; attendanceMonth: string;
  integrations: Record<string, { configured: boolean; label: string }>;
}
interface AuditRow { id: number; username: string; action: string; resource: string; detail: string; createdAt: string }
interface FeishuConfig {
  appId: string; appSecretConfigured: boolean; appToken: string; tableId: string; tableName: string;
  configured: boolean; recordCount: number; lastSyncAt: string; lastSyncCount: string;
  lastSyncMessage: string; lastSyncStatus: string;
}
interface FeishuRecords { total: number; columns: string[]; rows: { recordId: string; fields: Record<string, any> }[] }
interface FeishuTableOption { tableId: string; name: string }

interface HubEmployee {
  identityKey: string; displayName: string; department: string; title: string;
  globalRole: string; role: string | null; roleLabel: string;
  standingDeveloper: boolean; standingGrant: boolean;
  status: string; active: boolean; lastLoginAt: string; updatedAt: string;
}
interface HubSummary {
  total: number; active: number; lastSyncAt: string;
  employeeLastSyncAt: string; employeeLastSyncMessage: string;
  lastReportedAt: string; lastReportAccepted: string;
}
const GLOBAL_ROLE_LABEL: Record<string, string> = {
  platform_admin_super: '平台超级管理员',
  platform_admin_onlyview: '平台只读观察员',
  platform_developer: '平台开发者',
  platform_admin: '平台管理员',
};
const HUB_ROLE_OPTIONS = ['SUPERVISOR', 'STAT', 'MANAGER', 'ADMIN', 'EMPLOYEE', 'VIEWER'];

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

export default function MobileAdmin() {
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState<'users' | 'hub' | 'settings' | 'feishu' | 'logs'>('users');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(false);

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
  const [savedSettings, setSavedSettings] = useState({ businessDate: '', attendanceMonth: '' });

  const [feishuConfig, setFeishuConfig] = useState<FeishuConfig | null>(null);
  const [feishuForm, setFeishuForm] = useState({ appId: '', appSecret: '', appToken: '', tableId: '', tableName: '注塑报工明细' });
  const [feishuTables, setFeishuTables] = useState<FeishuTableOption[]>([]);
  const [feishuRecords, setFeishuRecords] = useState<FeishuRecords>({ total: 0, columns: [], rows: [] });
  const [feishuBusy, setFeishuBusy] = useState('');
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
      message.success(`已设为「${ROLE_LABEL[role] || role}」并回传集成中心`);
      await loadHub();
    } finally {
      setHubRoleSaving('');
    }
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ov, us, set, logs, fc, fr] = await Promise.all([
        api.get<Overview>('/admin/overview'),
        api.get<AdminUser[]>('/admin/users'),
        api.get<{ businessDate: string; attendanceMonth: string }>('/admin/settings'),
        api.get<AuditRow[]>('/admin/audit-logs'),
        api.get<FeishuConfig>('/admin/feishu/config'),
        api.get<FeishuRecords>('/admin/feishu/records', { params: { limit: 500 } }),
      ]);
      setOverview(ov);
      setUsers(us || []);
      setSavedSettings(set || { businessDate: '', attendanceMonth: '' });
      setBusinessDate(set?.businessDate ? dayjs(set.businessDate) : null);
      setAttendanceMonth(set?.attendanceMonth ? dayjs(`${set.attendanceMonth}-01`) : null);
      setAuditLogs(logs || []);
      setFeishuConfig(fc);
      setFeishuForm({
        appId: fc?.appId || '', appSecret: '', appToken: fc?.appToken || '',
        tableId: fc?.tableId || '', tableName: fc?.tableName || '注塑报工明细',
      });
      setFeishuRecords(fr || { total: 0, columns: [], rows: [] });
      await loadHub().catch(() => undefined);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadAll(); }, []);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ role: 'STAT', status: true });
    setModalOpen(true);
  };

  const openEdit = (u: AdminUser) => {
    setEditing(u);
    form.resetFields();
    form.setFieldsValue({
      username: u.username, displayName: u.displayName, role: u.role,
      department: u.department, status: u.status === 1,
    });
    setModalOpen(true);
  };

  const submitUser = async () => {
    const values = await form.validateFields();
    const payload = {
      username: values.username, displayName: values.displayName, role: values.role,
      department: values.department || '', status: values.status ? 1 : 0,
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

  const toggleStatus = async (u: AdminUser) => {
    try {
      await api.patch(`/admin/users/${u.id}/status`, { status: u.status === 1 ? 0 : 1 });
      message.success(u.status === 1 ? `已停用 ${u.displayName}` : `已启用 ${u.displayName}`);
      await loadAll();
    } catch { /* 拦截器提示 */ }
  };

  const removeUser = async (u: AdminUser) => {
    await api.delete(`/admin/users/${u.id}`);
    message.success(`已删除 ${u.displayName}`);
    await loadAll();
  };

  const submitReset = async () => {
    if (!resetUser) return;
    if (resetPwd.length < 6) return message.warning('新密码长度不能少于 6 位');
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
      message.success('系统参数已保存');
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
    tableName: feishuForm.tableName.trim() || '注塑报工明细',
  });

  const loadFeishuTables = async () => {
    if (!feishuForm.appId.trim()) return message.warning('请先填写飞书 App ID');
    if (!feishuForm.appToken.trim()) return message.warning('请粘贴多维表格链接或 app_token');
    if (!feishuForm.appSecret.trim() && !feishuConfig?.appSecretConfigured) return message.warning('请填写飞书 App Secret');
    setFeishuBusy('tables');
    try {
      const list = await api.post<FeishuTableOption[]>('/admin/feishu/tables', feishuPayload());
      setFeishuTables(list || []);
      if (list?.length) {
        const target = list.find((t) => t.name === feishuForm.tableName)
          || list.find((t) => t.name.includes(feishuForm.tableName)) || list[0];
        setFeishuForm((f) => ({ ...f, tableId: target.tableId, tableName: target.name }));
        message.success(`已获取 ${list.length} 张数据表，选择「${target.name}」`);
      } else {
        message.warning('该多维表格下没有读取到数据表');
      }
    } finally {
      setFeishuBusy('');
    }
  };

  const saveFeishu = async (silent = false) => {
    if (!feishuForm.appId.trim()) { message.warning('请填写飞书 App ID'); return null; }
    if (!feishuForm.appSecret.trim() && !feishuConfig?.appSecretConfigured) { message.warning('请填写飞书 App Secret'); return null; }
    if (!feishuForm.appToken.trim()) { message.warning('请粘贴多维表格链接或 app_token'); return null; }
    const cfg = await api.put<FeishuConfig>('/admin/feishu/config', feishuPayload());
    setFeishuConfig(cfg);
    setFeishuForm((f) => ({
      ...f, appSecret: '', appId: cfg.appId || f.appId, appToken: cfg.appToken || f.appToken,
      tableId: cfg.tableId || f.tableId, tableName: cfg.tableName || f.tableName,
    }));
    if (!silent) message.success('飞书配置已保存');
    return cfg;
  };

  const testFeishu = async () => {
    if (!feishuForm.appId.trim()) return message.warning('请先填写飞书 App ID');
    if (!feishuForm.appSecret.trim() && !feishuConfig?.appSecretConfigured) return message.warning('请填写飞书 App Secret');
    setFeishuBusy('test');
    try {
      const res = await api.post<any>('/admin/feishu/test', feishuPayload());
      if (res?.tables?.length) {
        setFeishuTables(res.tables);
        const target = res.tables.find((t: FeishuTableOption) => t.name === feishuForm.tableName)
          || res.tables.find((t: FeishuTableOption) => t.name.includes(feishuForm.tableName)) || res.tables[0];
        setFeishuForm((f) => ({ ...f, tableId: target.tableId, tableName: target.name }));
        message.success(`连接成功，共 ${res.tables.length} 张数据表`);
      } else {
        message.success('飞书应用凭证有效');
      }
    } finally {
      setFeishuBusy('');
    }
  };

  const syncFeishu = async () => {
    setFeishuBusy('sync');
    try {
      const cfg = await saveFeishu(true);
      if (!cfg) return;
      const res = await api.post<any>('/admin/feishu/sync', {
        tableId: feishuForm.tableId || cfg.tableId,
        tableName: feishuForm.tableName || cfg.tableName,
      });
      message.success(res?.message || '飞书数据读取完成');
      setFeishuKeyword('');
      await loadAll();
    } finally {
      setFeishuBusy('');
    }
  };

  const searchFeishu = async (val = feishuKeyword) => {
    setFeishuBusy('search');
    try {
      const res = await api.get<FeishuRecords>('/admin/feishu/records', { params: { limit: 500, keyword: val || undefined } });
      setFeishuRecords(res || { total: 0, columns: [], rows: [] });
    } finally {
      setFeishuBusy('');
    }
  };

  return (
    <div className="m-page m-admin-page">
      <div className="m-page-head">
        <div>
          <h1>系统管理</h1>
          <p>管理员工作台 · {overview?.activeUsers ?? '-'} / {overview?.totalUsers ?? '-'} 个启用账号</p>
        </div>
        <button type="button" className="m-icon-btn" onClick={loadAll}><ReloadOutlined spin={loading} /></button>
      </div>

      <div className="m-admin-stats">
        <div className="m-admin-stat">
          <span className="ic indigo"><TeamOutlined /></span>
          <b>{overview?.totalUsers ?? '-'}</b>
          <em>系统账号</em>
        </div>
        <div className="m-admin-stat">
          <span className="ic violet"><CalendarOutlined /></span>
          <b>{overview?.businessDate?.slice(5) ?? '-'}</b>
          <em>业务日期</em>
        </div>
        <div className="m-admin-stat">
          <span className="ic emerald"><CheckCircleFilled /></span>
          <b>{overview?.activeUsers ?? '-'}</b>
          <em>启用账号</em>
        </div>
      </div>

      <div className="m-pill-filter">
        <button type="button" className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>
          <TeamOutlined /> 用户管理
        </button>
        <button type="button" className={tab === 'hub' ? 'active' : ''} onClick={() => setTab('hub')}>
          <CloudDownloadOutlined /> 飞书员工
        </button>
        <button type="button" className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
          <SettingOutlined /> 系统参数
        </button>
        <button type="button" className={tab === 'feishu' ? 'active' : ''} onClick={() => setTab('feishu')}>
          <ApiOutlined /> 飞书集成
        </button>
        <button type="button" className={tab === 'logs' ? 'active' : ''} onClick={() => setTab('logs')}>
          <FileSearchOutlined /> 操作日志
        </button>
      </div>

      <Spin spinning={loading}>
        {tab === 'users' && (
          <>
            <div className="m-toolbar-row">
              <button type="button" className="m-primary-btn" onClick={openCreate}>
                <PlusOutlined /> 新增用户
              </button>
            </div>
            {users.length === 0 ? (
              <div className="m-empty">
                <div className="m-empty-icon"><TeamOutlined /></div>
                <div className="m-empty-title">暂无用户</div>
                <div className="m-empty-desc">点击右上角新增系统用户</div>
              </div>
            ) : (
              <div className="m-admin-list">
                {users.map((u) => (
                  <div key={u.id} className="m-admin-user-card">
                    <div className="m-admin-user-top">
                      <span className={`m-admin-avatar role-${u.role}`}>{u.displayName.slice(0, 1)}</span>
                      <div className="m-admin-user-main">
                        <b>{u.displayName}{u.username === currentUser?.username && <i>当前登录</i>}</b>
                        <span>@{u.username} · {u.department || '未填部门'}</span>
                      </div>
                      <span className={`m-admin-role role-${u.role}`}>{ROLE_LABEL[u.role] || u.role}</span>
                    </div>
                    <div className="m-admin-user-actions">
                      <button type="button" className="m-small-btn" onClick={() => openEdit(u)}><EditOutlined /> 编辑</button>
                      <button type="button" className="m-small-btn" onClick={() => { setResetUser(u); setResetPwd(''); }}><KeyOutlined /> 重置密码</button>
                      {u.username !== currentUser?.username && (
                        <>
                          <button type="button" className={`m-small-btn ${u.status === 1 ? 'danger' : ''}`} onClick={() => toggleStatus(u)}>
                            {u.status === 1 ? '停用' : '启用'}
                          </button>
                          <Popconfirm title={`删除用户 ${u.displayName}？`} description="删除后该账号将无法登录" okButtonProps={{ danger: true }} onConfirm={() => removeUser(u)}>
                            <button type="button" className="m-small-btn danger"><DeleteOutlined /> 删除</button>
                          </Popconfirm>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'hub' && (
          <div className="m-admin-settings">
            <div className="m-card m-admin-block">
              <h3>飞书员工（集成中心）</h3>
              <p className="m-admin-hint">
                集成中心每日 24:00 从飞书同步组织成员，这里拉取与本应用相关的飞书员工并写入「基础档案 → 人员档案」，每日 02:00 自动同步。
              </p>
              <p className="m-admin-hint">
                平台员工账号 {hubSummary?.total ?? hubEmployees.length} 个（启用 {hubSummary?.active ?? hubEmployees.filter((e) => e.active).length}）· 上次拉取 {hubSummary?.employeeLastSyncAt || '—'}
              </p>
              <div className="m-toolbar-row">
                <button type="button" className="m-primary-btn" disabled={hubSyncing} onClick={syncHubEmployees}>
                  <CloudDownloadOutlined /> {hubSyncing ? '拉取中…' : '从集成中心拉取飞书员工'}
                </button>
                <button type="button" className="m-small-btn" disabled={hubReporting} onClick={reportHubRoles}>
                  <SyncOutlined /> 重新回传角色
                </button>
              </div>
            </div>
            {hubEmployees.length === 0 ? (
              <div className="m-empty">
                <div className="m-empty-icon"><TeamOutlined /></div>
                <div className="m-empty-title">暂无飞书员工</div>
                <div className="m-empty-desc">点击「从集成中心拉取飞书员工」</div>
              </div>
            ) : (
              <div className="m-admin-list">
                {hubEmployees.map((e) => (
                  <div key={e.identityKey} className="m-admin-user-card">
                    <div className="m-admin-user-top">
                      <span className="m-admin-avatar role-EMPLOYEE">{(e.displayName || e.identityKey).slice(0, 1)}</span>
                      <div className="m-admin-user-main">
                        <b>{e.displayName || e.identityKey}</b>
                        <span>{GLOBAL_ROLE_LABEL[e.globalRole] || e.globalRole || '—'} · {e.department || '未填部门'}{e.title ? ` · ${e.title}` : ''}</span>
                      </div>
                      <span className={`m-admin-role ${e.active ? 'role-EMPLOYEE' : 'role-VIEWER'}`}>{e.active ? '在职' : '已停用'}</span>
                    </div>
                    <div className="m-admin-user-actions" style={{ alignItems: 'center' }}>
                      <Select
                        size="small"
                        style={{ width: 132 }}
                        value={e.role || undefined}
                        placeholder="未分配角色"
                        disabled={!e.active || hubRoleSaving === e.identityKey}
                        options={HUB_ROLE_OPTIONS.map((r) => ({ value: r, label: ROLE_LABEL[r] || r }))}
                        onChange={(role) => changeHubRole(e.identityKey, role)}
                      />
                      <span className="m-admin-hint">@{e.identityKey}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="m-admin-settings">
            <div className="m-card m-admin-block">
              <h3>基础参数</h3>
              <label className="m-field">
                <span>业务日期</span>
                <DatePicker style={{ width: '100%' }} size="large" value={businessDate} onChange={(v) => setBusinessDate(v)} format="YYYY-MM-DD" allowClear={false} />
              </label>
              <label className="m-field">
                <span>考勤月份</span>
                <DatePicker picker="month" style={{ width: '100%' }} size="large" value={attendanceMonth} onChange={(v) => setAttendanceMonth(v)} format="YYYY-MM" allowClear={false} />
              </label>
              <button type="button" className="m-primary-btn m-admin-save" disabled={settingsSaving} onClick={saveSettings}>
                {settingsSaving ? '保存中…' : '保存参数'}
              </button>
              <p className="m-admin-hint">当前保存值：业务日期 {savedSettings.businessDate} · 考勤月份 {savedSettings.attendanceMonth}</p>
            </div>

            <div className="m-card m-admin-block">
              <h3>系统连接状态</h3>
              {overview && Object.entries(overview.integrations).map(([key, it]) => (
                <div key={key} className="m-admin-integration">
                  {it.configured ? <CheckCircleFilled className="ok" /> : <MinusCircleOutlined className="off" />}
                  <div>
                    <b>{it.label}</b>
                    <span>{it.configured ? '已配置，可正常使用' : '未配置，暂未启用'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'feishu' && (
          <div className="m-admin-settings">
            <div className="m-admin-block">
              <h3>飞书多维表格连接</h3>
              <div className={`m-feishu-status ${feishuConfig?.configured ? 'ok' : 'off'}`}>
                {feishuConfig?.configured ? <CheckCircleFilled /> : <MinusCircleOutlined />}
                <span>
                  {feishuConfig?.configured
                    ? (feishuConfig.lastSyncAt ? `已连接 · 最近读取 ${feishuConfig.lastSyncAt}` : '已配置，等待读取数据')
                    : '尚未配置飞书应用'}
                </span>
              </div>
              <label className="m-field">
                <span>飞书应用 App ID</span>
                <Input size="large" placeholder="如：cli_a8xxxxxxxxxxxx" value={feishuForm.appId}
                  onChange={(e) => setFeishuForm((f) => ({ ...f, appId: e.target.value }))} autoComplete="off" />
              </label>
              <label className="m-field">
                <span>飞书应用 App Secret</span>
                <Input.Password size="large" placeholder={feishuConfig?.appSecretConfigured ? '已配置，留空保持不变' : '请输入 App Secret'}
                  value={feishuForm.appSecret} onChange={(e) => setFeishuForm((f) => ({ ...f, appSecret: e.target.value }))} autoComplete="new-password" />
              </label>
              <label className="m-field">
                <span>多维表格链接 / app_token</span>
                <Input size="large" prefix={<LinkOutlined />} placeholder="粘贴多维表格链接" value={feishuForm.appToken}
                  onChange={(e) => setFeishuForm((f) => ({ ...f, appToken: e.target.value }))} autoComplete="off" />
              </label>
              <button type="button" className="m-soft-btn m-feishu-table-btn" disabled={feishuBusy === 'tables'} onClick={loadFeishuTables}>
                <LinkOutlined /> {feishuBusy === 'tables' ? '读取中…' : '获取数据表'}
              </button>
              <label className="m-field">
                <span>目标数据表</span>
                <Select
                  style={{ width: '100%' }}
                  size="large"
                  showSearch
                  allowClear
                  placeholder="获取数据表后选择"
                  value={feishuForm.tableId || undefined}
                  onChange={(v) => {
                    const t = feishuTables.find((x) => x.tableId === v);
                    setFeishuForm((f) => ({ ...f, tableId: v || '', tableName: t?.name || f.tableName }));
                  }}
                  options={feishuTables.map((t) => ({ value: t.tableId, label: t.name }))}
                  optionFilterProp="label"
                />
              </label>
              <label className="m-field">
                <span>自动匹配表名</span>
                <Input size="large" placeholder="注塑报工明细" value={feishuForm.tableName}
                  onChange={(e) => setFeishuForm((f) => ({ ...f, tableName: e.target.value }))} />
              </label>
              <div className="m-feishu-actions">
                <button type="button" className="m-soft-btn" disabled={feishuBusy === 'test'} onClick={testFeishu}>
                  {feishuBusy === 'test' ? '测试中…' : '测试连接'}
                </button>
                <button type="button" className="m-primary-btn" disabled={feishuBusy === 'sync'} onClick={syncFeishu}>
                  <CloudDownloadOutlined /> {feishuBusy === 'sync' ? '读取中…' : '立即读取数据'}
                </button>
              </div>
              <p className="m-admin-hint">
                需在飞书开放平台为自建应用开通多维表格读取权限，并把应用添加为该表格的协作者。
              </p>
            </div>

            <div className="m-admin-block">
              <h3>注塑报工明细 · {feishuRecords.total} 条</h3>
              <div className="m-feishu-search">
                <Input size="large" placeholder="搜索记录内容" value={feishuKeyword}
                  onChange={(e) => setFeishuKeyword(e.target.value)}
                  onPressEnter={() => searchFeishu(feishuKeyword)} />
                <button type="button" className="m-icon-btn" onClick={() => searchFeishu(feishuKeyword)}><SyncOutlined spin={feishuBusy === 'search'} /></button>
              </div>
              {feishuRecords.rows.length === 0 ? (
                <div className="m-admin-hint m-feishu-empty">
                  {feishuConfig?.configured ? '尚未读取数据，点击上方「立即读取数据」' : '配置完成后读取飞书「注塑报工明细」'}
                </div>
              ) : (
                <div className="m-feishu-records">
                  {feishuRecords.rows.slice(0, 50).map((r, idx) => (
                    <div key={r.recordId} className="m-feishu-record">
                      <div className="m-feishu-record-head"><b>记录 {idx + 1}</b><span>{r.recordId}</span></div>
                      {feishuRecords.columns.map((c) => (
                        <div key={c} className="m-feishu-row">
                          <span>{c}</span>
                          <b>{feishuCellText(r.fields?.[c]) || '—'}</b>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'logs' && (
          auditLogs.length === 0 ? (
            <div className="m-empty">
              <div className="m-empty-icon"><FileSearchOutlined /></div>
              <div className="m-empty-title">暂无操作日志</div>
              <div className="m-empty-desc">管理员新增用户或修改参数后会记录在这里</div>
            </div>
          ) : (
            <div className="m-admin-list">
              {auditLogs.map((log) => (
                <div key={log.id} className="m-admin-log-card">
                  <div className="m-admin-log-head">
                    <b>{log.action}</b>
                    <span>{log.createdAt}</span>
                  </div>
                  <p>{log.detail || '—'}</p>
                  <em>操作人：{log.username}</em>
                </div>
              ))}
            </div>
          )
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
            <Input size="large" placeholder="如：chenli" disabled={!!editing} autoComplete="off" />
          </Form.Item>
          <Form.Item name="displayName" label="姓名" rules={[{ required: true, message: '请输入姓名' }]}>
            <Input size="large" placeholder="如：陈丽" autoComplete="off" />
          </Form.Item>
          <Form.Item name="role" label="角色" rules={[{ required: true, message: '请选择角色' }]}>
            <Select size="large" options={[
              { value: 'SUPERVISOR', label: '车间主管' },
              { value: 'STAT', label: '车间统计' },
              { value: 'EMPLOYEE', label: '车间员工' },
              { value: 'ADMIN', label: '系统管理员' },
            ]} />
          </Form.Item>
          <Form.Item name="department" label="部门">
            <Input size="large" placeholder="如：生产部" />
          </Form.Item>
          {!editing && (
            <Form.Item name="password" label="初始密码" rules={[{ required: true, message: '请输入初始密码' }, { min: 6, message: '密码长度不能少于 6 位' }]}>
              <Input.Password size="large" placeholder="至少 6 位" autoComplete="new-password" />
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
        <Input.Password size="large" placeholder="请输入新密码（至少 6 位）" value={resetPwd} onChange={(e) => setResetPwd(e.target.value)} autoComplete="new-password" />
      </Modal>
    </div>
  );
}