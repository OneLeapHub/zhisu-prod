import React, { useEffect, useRef, useState } from 'react';
import { Input, Select, InputNumber, Modal, Spin, Tag, message } from 'antd';
import {
  LeftOutlined, RightOutlined, SaveOutlined, SendOutlined,
  CameraOutlined, PictureOutlined, ScanOutlined, CloseOutlined,
  PlusOutlined, EditOutlined, CheckCircleFilled, ClockCircleOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAuth } from '../auth';

const MACHINES = ['38#', '39#', '40#', '41#', '42#', '43#', '45#', '流水线'];
const OPERATION_METHODS = ['自动', '半自动', '手动'];
const SHIFTS = ['白班', '夜班'];
const ABNORMALITIES = ['无', '设备异常', '模具异常', '物料异常', '品质异常', '其他'];

interface EmpRecord {
  id: number;
  workDate: string;
  employeeUsername: string;
  employeeName: string;
  operator: string;
  machine: string;
  productionLine: string;
  operationMethod: string;
  defectQty: number;
  defectDesc: string;
  shift: string;
  machineHours: number;
  remark: string;
  abnormality: string;
  materialCode: string;
  materialPhoto: string;
  status: string;
  submittedAt?: string;
  updatedAt?: string;
}

interface EmpForm {
  id: number | null;
  operator: string;
  machine: string;
  productionLine: string;
  operationMethod: string;
  defectQty: number;
  defectDesc: string;
  shift: string;
  machineHours: number;
  remark: string;
  abnormality: string;
  materialCode: string;
  materialPhoto: string;
  status: string;
}

function fileToCompressedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解析失败'));
      img.onload = () => {
        const maxSide = 1280;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('无法处理图片'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function MobileEmployee() {
  const { user } = useAuth();
  const [today, setToday] = useState('2026-12-22');
  const [date, setDate] = useState('2026-12-22');
  const [records, setRecords] = useState<EmpRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<'' | '草稿' | '已提交'>('');
  const [dirty, setDirty] = useState(false);
  const [form, setForm] = useState<EmpForm>({
    id: null,
    operator: '',
    machine: '',
    productionLine: '',
    operationMethod: '',
    defectQty: 0,
    defectDesc: '',
    shift: '白班',
    machineHours: 0,
    remark: '',
    abnormality: '无',
    materialCode: '',
    materialPhoto: '',
    status: '草稿',
  });

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanStreamRef = useRef<MediaStream | null>(null);
  const scanStopRef = useRef(false);

  const [scanOpen, setScanOpen] = useState(false);
  const [scanManual, setScanManual] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanHint, setScanHint] = useState('');

  const patch = (p: Partial<EmpForm>) => {
    setForm((prev) => ({ ...prev, ...p }));
    setDirty(true);
  };

  const applyRecord = (r: EmpRecord) => {
    setForm({
      id: r.id,
      operator: r.operator || '',
      machine: r.machine || '',
      productionLine: r.productionLine || '',
      operationMethod: r.operationMethod || '',
      defectQty: Number(r.defectQty) || 0,
      defectDesc: r.defectDesc || '',
      shift: r.shift || '白班',
      machineHours: Number(r.machineHours) || 0,
      remark: r.remark || '',
      abnormality: r.abnormality || '无',
      materialCode: r.materialCode || '',
      materialPhoto: r.materialPhoto || '',
      status: r.status || '草稿',
    });
    setDirty(false);
  };

  const blankForm = (): EmpForm => ({
    id: null,
    operator: user?.displayName || '',
    machine: '',
    productionLine: '',
    operationMethod: '',
    defectQty: 0,
    defectDesc: '',
    shift: '白班',
    machineHours: 0,
    remark: '',
    abnormality: '无',
    materialCode: '',
    materialPhoto: '',
    status: '草稿',
  });

  const load = async (d = date, pickLatest = true) => {
    setLoading(true);
    try {
      const list = await api.get<EmpRecord[]>('/employee-reports/my', { params: { date: d } });
      const rows = list || [];
      setRecords(rows);
      if (pickLatest) {
        if (rows.length > 0) {
          applyRecord(rows[0]);
        } else {
          setForm({ ...blankForm(), operator: user?.displayName || '' });
          setDirty(false);
        }
      }
    } catch {
      message.error('报工记录加载失败');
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
    return () => stopScan();
  }, []);

  const changeDate = (d: string) => {
    setDate(d);
    load(d);
  };

  const stopScan = () => {
    scanStopRef.current = true;
    if (scanStreamRef.current) {
      scanStreamRef.current.getTracks().forEach((t) => t.stop());
      scanStreamRef.current = null;
    }
    setScanning(false);
  };

  const closeScan = () => {
    stopScan();
    setScanOpen(false);
  };

  const openScan = () => {
    setScanManual(form.materialCode || '');
    setScanHint('');
    setScanOpen(true);
  };

  const applyScanCode = (code: string) => {
    const val = code.trim();
    if (!val) {
      message.warning('请输入或扫描物料标签码');
      return;
    }
    patch({ materialCode: val });
    message.success('物料标签已识别');
    closeScan();
  };

  const startCameraScan = async () => {
    const w = window as any;
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanHint('当前环境无法调用摄像头，请在下方手动输入物料标签码');
      return;
    }
    if (typeof w.BarcodeDetector === 'undefined') {
      setScanHint('当前浏览器不支持自动识别条码，请在下方手动输入物料标签码');
      return;
    }
    try {
      setScanHint('正在打开摄像头…');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      scanStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      const detector = new w.BarcodeDetector({
        formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'data_matrix'],
      });
      scanStopRef.current = false;
      setScanning(true);
      setScanHint('请将物料标签对准摄像头');
      const tick = async () => {
        if (scanStopRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes && codes.length && codes[0].rawValue) {
            stopScan();
            applyScanCode(String(codes[0].rawValue));
            return;
          }
        } catch { /* 识别失败时继续重试 */ }
        window.setTimeout(tick, 260);
      };
      tick();
    } catch {
      setScanning(false);
      setScanHint('摄像头打开失败，请检查权限，或在下方手动输入物料标签码');
    }
  };

  const onPhotoPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      message.warning('请选择图片文件');
      return;
    }
    try {
      const dataUrl = await fileToCompressedDataUrl(file);
      patch({ materialPhoto: dataUrl });
    } catch {
      message.error('图片处理失败，请重新选择');
    }
  };

  const validateForSubmit = (): boolean => {
    if (!form.operator.trim()) { message.warning('请填写操作人员'); return false; }
    if (!form.machine) { message.warning('请选择设备机台号'); return false; }
    if (!form.shift) { message.warning('请选择班次'); return false; }
    if (Number(form.defectQty) < 0) { message.warning('次品数量不能小于 0'); return false; }
    if (form.abnormality && form.abnormality !== '无' && !form.remark.trim() && !form.defectDesc.trim()) {
      message.warning('存在异常情况时，请在备注或次品描述中说明');
      return false;
    }
    return true;
  };

  const saveRecord = async (status: '草稿' | '已提交') => {
    if (status === '已提交' && !validateForSubmit()) return;
    setSaving(status);
    try {
      const payload = {
        ...form,
        workDate: date,
        status,
        defectQty: Number(form.defectQty) || 0,
        machineHours: Number(form.machineHours) || 0,
      };
      const res = await api.post<any>('/employee-reports/save', payload);
      message.success(status === '已提交' ? '报工已提交' : '草稿已保存');
      const savedId = res?.id;
      const list = await api.get<EmpRecord[]>('/employee-reports/my', { params: { date } });
      const rows = list || [];
      setRecords(rows);
      const saved = rows.find((r) => r.id === savedId) || rows[0];
      if (saved) applyRecord(saved);
      setDirty(false);
    } finally {
      setSaving('');
    }
  };

  const resetNew = () => {
    setForm({ ...blankForm(), operator: user?.displayName || '' });
    setDirty(false);
    message.info('已切换为新建报工');
  };

  const dateObj = dayjs(date);
  const isToday = date === today;

  return (
    <div className="m-page m-emp-page">
      <div className="m-page-head m-emp-head">
        <div>
          <h1>注塑报工</h1>
          <p>{user?.displayName || '员工'} · {form.id ? `当前编辑 #${form.id}` : '新建报工'}{dirty ? ' · 有未保存修改' : ''}</p>
        </div>
        <div className="m-emp-head-actions">
          <button type="button" className="m-emp-save" disabled={!!saving} onClick={() => saveRecord('草稿')}>
            <SaveOutlined /> {saving === '草稿' ? '保存中' : '保存'}
          </button>
          <button type="button" className="m-emp-submit" disabled={!!saving} onClick={() => saveRecord('已提交')}>
            <SendOutlined /> {saving === '已提交' ? '提交中' : '提交'}
          </button>
        </div>
      </div>

      <div className="m-emp-date-row">
        <button type="button" className="m-emp-arrow" onClick={() => changeDate(dateObj.subtract(1, 'day').format('YYYY-MM-DD'))}>
          <LeftOutlined />
        </button>
        <div className="m-emp-date-center">
          <b>{date}</b>
          {isToday ? <span>今天</span> : (
            <button type="button" onClick={() => changeDate(today)}>回到今天 {today.slice(5)}</button>
          )}
        </div>
        <button type="button" className="m-emp-arrow" onClick={() => changeDate(dateObj.add(1, 'day').format('YYYY-MM-DD'))}>
          <RightOutlined />
        </button>
      </div>

      <Spin spinning={loading}>
        <div className="m-emp-form">
          <section className="m-emp-block">
            <div className="m-emp-block-title">
              <span className="dot"><ScanOutlined /></span>
              <div>
                <b>物料标签扫码</b>
                <em>{form.materialCode ? `已识别：${form.materialCode}` : '点击下方区域扫描或输入物料标签码'}</em>
              </div>
              {form.materialCode && (
                <button type="button" className="m-emp-clear" onClick={() => patch({ materialCode: '' })}>清除</button>
              )}
            </div>
            <button type="button" className="m-emp-scan-box" onClick={openScan}>
              {form.materialCode ? (
                <>
                  <span className="m-emp-scan-ok"><CheckCircleFilled /></span>
                  <b>{form.materialCode}</b>
                  <em>点击重新扫码</em>
                </>
              ) : (
                <>
                  <span className="m-emp-scan-icon"><CameraOutlined /></span>
                  <em>点击扫码</em>
                </>
              )}
            </button>
          </section>

          <section className="m-emp-block">
            <div className="m-emp-block-title">
              <span className="dot photo"><PictureOutlined /></span>
              <div>
                <b>物料照片</b>
                <em>{form.materialPhoto ? '已添加照片，点击可重新拍摄' : '拍摄或从相册选择物料照片'}</em>
              </div>
              {form.materialPhoto && (
                <button type="button" className="m-emp-clear" onClick={() => patch({ materialPhoto: '' })}>删除</button>
              )}
            </div>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={onPhotoPicked}
            />
            <button type="button" className="m-emp-photo-box" onClick={() => photoInputRef.current?.click()}>
              {form.materialPhoto ? (
                <img src={form.materialPhoto} alt="物料照片" />
              ) : (
                <>
                  <span className="m-emp-photo-icon"><PictureOutlined /></span>
                  <em>点击上传 / 拍照</em>
                </>
              )}
            </button>
          </section>

          <section className="m-emp-block">
            <div className="m-emp-block-title">
              <span className="dot form"><EditOutlined /></span>
              <div>
                <b>报工信息</b>
                <em>带 * 为提交必填项</em>
              </div>
            </div>

            <div className="m-form-grid-2">
              <label>
                <span>操作人员 <i>*</i></span>
                <Input
                  size="large"
                  value={form.operator}
                  placeholder="填写操作人员"
                  onChange={(e) => patch({ operator: e.target.value })}
                />
              </label>
              <label>
                <span>设备机台号 <i>*</i></span>
                <Select
                  size="large"
                  style={{ width: '100%' }}
                  value={form.machine || undefined}
                  placeholder="选择机台"
                  options={MACHINES.map((m) => ({ label: m, value: m }))}
                  onChange={(v) => patch({ machine: v })}
                />
              </label>
              <label>
                <span>生产线</span>
                <Input
                  size="large"
                  value={form.productionLine}
                  placeholder="如 A线"
                  onChange={(e) => patch({ productionLine: e.target.value })}
                />
              </label>
              <label>
                <span>操作方式</span>
                <Select
                  size="large"
                  style={{ width: '100%' }}
                  value={form.operationMethod || undefined}
                  placeholder="选择方式"
                  options={OPERATION_METHODS.map((m) => ({ label: m, value: m }))}
                  onChange={(v) => patch({ operationMethod: v })}
                />
              </label>
              <label>
                <span>次品数量</span>
                <InputNumber
                  size="large"
                  style={{ width: '100%' }}
                  min={0}
                  precision={0}
                  value={form.defectQty}
                  onChange={(v) => patch({ defectQty: Number(v) || 0 })}
                />
              </label>
              <label>
                <span>次品描述</span>
                <Input
                  size="large"
                  value={form.defectDesc}
                  placeholder="如飞边、缺胶"
                  onChange={(e) => patch({ defectDesc: e.target.value })}
                />
              </label>
              <label>
                <span>班次 <i>*</i></span>
                <Select
                  size="large"
                  style={{ width: '100%' }}
                  value={form.shift}
                  options={SHIFTS.map((s) => ({ label: s, value: s }))}
                  onChange={(v) => patch({ shift: v })}
                />
              </label>
              <label>
                <span>总机时（小时）</span>
                <InputNumber
                  size="large"
                  style={{ width: '100%' }}
                  min={0}
                  max={24}
                  step={0.5}
                  precision={1}
                  value={form.machineHours}
                  onChange={(v) => patch({ machineHours: Number(v) || 0 })}
                />
              </label>
              <label>
                <span>备注</span>
                <Input
                  size="large"
                  value={form.remark}
                  placeholder="补充说明"
                  onChange={(e) => patch({ remark: e.target.value })}
                />
              </label>
              <label>
                <span>异常情况</span>
                <Select
                  size="large"
                  style={{ width: '100%' }}
                  value={form.abnormality || '无'}
                  options={ABNORMALITIES.map((s) => ({ label: s, value: s }))}
                  onChange={(v) => patch({ abnormality: v })}
                />
              </label>
            </div>

            {form.id && (
              <div className="m-emp-current-status">
                {form.status === '已提交'
                  ? <><CheckCircleFilled /> 当前记录已提交{records.find((r) => r.id === form.id)?.submittedAt ? ` · ${dayjs(records.find((r) => r.id === form.id)?.submittedAt).format('MM-DD HH:mm')}` : ''}</>
                  : <><ClockCircleOutlined /> 当前记录为草稿，尚未提交</>}
                <button type="button" onClick={resetNew}><PlusOutlined /> 新建报工</button>
              </div>
            )}
          </section>

          {records.length > 0 && (
            <section className="m-emp-block">
              <div className="m-emp-block-title">
                <span className="dot list"><ClockCircleOutlined /></span>
                <div>
                  <b>当日我的报工</b>
                  <em>{date} 共 {records.length} 条，点击可继续编辑</em>
                </div>
              </div>
              <div className="m-emp-records">
                {records.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className={`m-emp-record ${form.id === r.id ? 'active' : ''}`}
                    onClick={() => applyRecord(r)}
                  >
                    <div className="m-emp-record-top">
                      <b>{r.machine || '未选机台'} · {r.shift || '—'}</b>
                      <Tag color={r.status === '已提交' ? 'green' : 'orange'} style={{ margin: 0 }}>{r.status}</Tag>
                    </div>
                    <div className="m-emp-record-sub">
                      <span>操作人员 {r.operator || '—'}</span>
                      <span>次品 {r.defectQty ?? 0}</span>
                      <span>机时 {Number(r.machineHours) || 0}h</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </Spin>

      <Modal
        open={scanOpen}
        onCancel={closeScan}
        footer={null}
        centered
        width="92%"
        title="物料标签扫码"
        destroyOnClose
      >
        <div className="m-emp-scan-modal">
          {scanning ? (
            <div className="m-emp-scan-video-wrap">
              <video ref={videoRef} playsInline muted />
              <span className="m-emp-scan-line" />
            </div>
          ) : (
            <button type="button" className="m-emp-scan-camera-btn" onClick={startCameraScan}>
              <CameraOutlined /> 打开摄像头扫码
            </button>
          )}
          {scanHint && <div className="m-emp-scan-hint">{scanHint}</div>}
          <div className="m-emp-scan-manual">
            <Input
              size="large"
              value={scanManual}
              placeholder="手动输入物料标签码"
              onChange={(e) => setScanManual(e.target.value)}
              onPressEnter={() => applyScanCode(scanManual)}
            />
            <button type="button" className="m-emp-submit" onClick={() => applyScanCode(scanManual)}>确认</button>
          </div>
          {scanning && (
            <button type="button" className="m-emp-scan-stop" onClick={stopScan}>
              <CloseOutlined /> 停止扫码
            </button>
          )}
        </div>
      </Modal>
    </div>
  );
}