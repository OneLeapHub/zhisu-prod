import React, { useEffect, useState } from 'react';
import {
  Spin, Modal, Form, Input, Select, Switch, DatePicker, Popconfirm, message, Empty,
} from 'antd';
import {
  ReloadOutlined, PlusOutlined, EditOutlined, KeyOutlined, DeleteOutlined,
  TeamOutlined, SettingOutlined, FileSearchOutlined, CalendarOutlined,
  CheckCircleFilled, MinusCircleOutlined,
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

export default function MobileAdmin() {
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState<'users' | 'settings' | 'logs'>('users');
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

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ov, us, set, logs] = await Promise.all([
        api.get<Overview>('/admin/overview'),
        api.get<AdminUser[]>('/admin/users'),
        api.get<{ businessDate: string; attendanceMonth: string }>('/admin/settings'),
        api.get<AuditRow[]>('/admin/audit-logs'),
      ]);
      setOverview(ov);
      setUsers(us || []);
      setSavedSettings(set || { businessDate: '', attendanceMonth: '' });
      setBusinessDate(set?.businessDate ? dayjs(set.businessDate) : null);
      setAttendanceMonth(set?.attendanceMonth ? dayjs(`${set.attendanceMonth}-01`) : null);
      setAuditLogs(logs || []);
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
        <button type="button" className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
          <SettingOutlined /> 系统参数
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