import { beijingToday } from '../beijingDate';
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

const DEFAULT_MACHINES = ['38#', '39#', '40#', '41#', '42#', '43#', '45#', '流水线'];
const MACHINE_STORE_KEY = 'zhisu_employee_machines';
const OPERATION_METHODS = ['自动', '半自动', '手动'];
const SHIFTS = ['白班', '夜班'];
const WORKSHOPS = ['注塑车间', '包装车间', '装配车间'];
const MACHINE_TYPES = ['1*1', '1*2', '1*4', '1*8', '1+1', '2+2', '4+4', '8+8', '1+1+1'];
const ROBOT_ARMS = ['否', '是'];
const ABNORMALITIES = ['无', '设备异常', '模具异常', '物料异常', '品质异常', '其他'];

function calcMoldCount(machineType: string): number {
  const t = String(machineType || '').replace(/\s/g, '').replace(/×/g, '*').replace(/＋/g, '+');
  if (t === '1+1+1') return 3;
  if (['1+1', '2+2', '4+4', '8+8'].includes(t)) return 2;
  if (['1*1', '1*2', '1*4', '1*8'].includes(t)) return 1;
  return 0;
}

interface EmpRecord {
  id: number;
  workDate: string;
  employeeUsername: string;
  employeeName: string;
  operator: string;
  machine: string;
  machineCode?: string;
  productionLine: string;
  workshop?: string;
  operationMethod: string;
  machineType?: string;
  productName?: string;
  specification?: string;
  productionQty?: number;
  qualifiedQty?: number;
  defectQty: number;
  defectDesc: string;
  shift: string;
  machineHours: number;
  productCodeStart?: string;
  productCodeEnd?: string;
  cavityCount?: number;
  cavityBlockedCount?: number;
  moldMaterialTypes?: number;
  moldBlockedProducts?: number;
  remark: string;
  robotArm?: string;
  abnormality: string;
  abnormalStart?: string;
  abnormalEnd?: string;
  totalMoldShots?: number;
  workOrderCode?: string;
  materialCode: string;
  materialPhoto: string;
  materialTagPhoto?: string;
  labelPhoto?: string;
  status: string;
  submittedAt?: string;
  updatedAt?: string;
}

interface EmpForm {
  id: number | null;
  operator: string;
  machine: string;
  machineCode: string;
  productionLine: string;
  workshop: string;
  operationMethod: string;
  machineType: string;
  productName: string;
  specification: string;
  productionQty: number;
  defectQty: number;
  defectDesc: string;
  productCodeStart: string;
  productCodeEnd: string;
  shift: string;
  machineHours: number;
  cavityBlockedCount: number;
  moldBlockedProducts: number;
  remark: string;
  robotArm: string;
  abnormality: string;
  abnormalStart: string;
  abnormalEnd: string;
  totalMoldShots: number;
  workOrderCode: string;
  materialCode: string;
  materialPhoto: string;
  materialTagPhoto: string;
  labelPhoto: string;
  status: string;
}

function localDateTimeValue(v?: string) {
  if (!v) return '';
  return String(v).replace(' ', 'T').slice(0, 16);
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
  const [today, setToday] = useState(beijingToday());
  const [date, setDate] = useState(beijingToday());
  const [records, setRecords] = useState<EmpRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<'' | '草稿' | '已提交'>('');
  const [dirty, setDirty] = useState(false);
  const [form, setForm] = useState<EmpForm>({
    id: null,
    operator: '',
    machine: '',
    machineCode: '',
    productionLine: '',
    workshop: '注塑车间',
    operationMethod: '',
    machineType: '',
    productName: '',
    specification: '',
    productionQty: 0,
    defectQty: 0,
    defectDesc: '',
    productCodeStart: '',
    productCodeEnd: '',
    shift: '白班',
    machineHours: 0,
    cavityBlockedCount: 0,
    moldBlockedProducts: 0,
    remark: '',
    robotArm: '否',
    abnormality: '无',
    abnormalStart: '',
    abnormalEnd: '',
    totalMoldShots: 0,
    workOrderCode: '',
    materialCode: '',
    materialPhoto: '',
    materialTagPhoto: '',
    labelPhoto: '',
    status: '草稿',
  });
  const [machineOptions, setMachineOptions] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MACHINE_STORE_KEY) || '[]');
      if (Array.isArray(saved) && saved.length) return Array.from(new Set([...DEFAULT_MACHINES, ...saved.map(String)]));
    } catch { /* ignore */ }
    return DEFAULT_MACHINES;
  });
  const [newMachineOpen, setNewMachineOpen] = useState(false);
  const [newMachineCode, setNewMachineCode] = useState('');

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const tagPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const labelPhotoInputRef = useRef<HTMLInputElement | null>(null);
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
      machineCode: r.machineCode || '',
      productionLine: r.productionLine || '',
      workshop: r.workshop || '注塑车间',
      operationMethod: r.operationMethod || '',
      machineType: r.machineType || '',
      productName: r.productName || '',
      specification: r.specification || '',
      productionQty: Number(r.productionQty) || 0,
      defectQty: Number(r.defectQty) || 0,
      defectDesc: r.defectDesc || '',
      productCodeStart: r.productCodeStart || '',
      productCodeEnd: r.productCodeEnd || '',
      shift: r.shift || '白班',
      machineHours: Number(r.machineHours) || 0,
      cavityBlockedCount: Number(r.cavityBlockedCount) || 0,
      moldBlockedProducts: Number(r.moldBlockedProducts) || 0,
      remark: r.remark || '',
      robotArm: r.robotArm || '否',
      abnormality: r.abnormality || '无',
      abnormalStart: localDateTimeValue(r.abnormalStart),
      abnormalEnd: localDateTimeValue(r.abnormalEnd),
      totalMoldShots: Number(r.totalMoldShots) || 0,
      workOrderCode: r.workOrderCode || '',
      materialCode: r.materialCode || '',
      materialPhoto: r.materialPhoto || '',
      materialTagPhoto: r.materialTagPhoto || '',
      labelPhoto: r.labelPhoto || '',
      status: r.status || '草稿',
    });
    setDirty(false);
  };

  const blankForm = (): EmpForm => ({
    id: null,
    operator: user?.displayName || '',
    machine: '',
    machineCode: '',
    productionLine: '',
    workshop: '注塑车间',
    operationMethod: '',
    machineType: '',
    productName: '',
    specification: '',
    productionQty: 0,
    defectQty: 0,
    defectDesc: '',
    productCodeStart: '',
    productCodeEnd: '',
    shift: '白班',
    machineHours: 0,
    cavityBlockedCount: 0,
    moldBlockedProducts: 0,
    remark: '',
    robotArm: '否',
    abnormality: '无',
    abnormalStart: '',
    abnormalEnd: '',
    totalMoldShots: 0,
    workOrderCode: '',
    materialCode: '',
    materialPhoto: '',
    materialTagPhoto: '',
    labelPhoto: '',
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
      const d = b?.today || beijingToday();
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

  const onPhotoPicked = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'materialPhoto' | 'materialTagPhoto' | 'labelPhoto',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      message.warning('请选择图片文件');
      return;
    }
    try {
      const dataUrl = await fileToCompressedDataUrl(file);
      patch({ [field]: dataUrl } as Partial<EmpForm>);
    } catch {
      message.error('图片处理失败，请重新选择');
    }
  };

  const addMachine = () => {
    const code = newMachineCode.trim();
    if (!code) {
      message.warning('请输入机台编码');
      return;
    }
    const next = Array.from(new Set([...machineOptions, code]));
    setMachineOptions(next);
    try { localStorage.setItem(MACHINE_STORE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    patch({ machineCode: code, machine: code });
    setNewMachineCode('');
    setNewMachineOpen(false);
    message.success(`机台 ${code} 已添加并选中`);
  };

  const validateForSubmit = (): boolean => {
    if (!form.operator.trim()) { message.warning('请填写操作人员'); return false; }
    if (!form.machine) { message.warning('请选择设备机台号'); return false; }
    if (!form.shift) { message.warning('请选择班次'); return false; }
    if (Number(form.productionQty) < 0) { message.warning('生产数量不能小于 0'); return false; }
    if (Number(form.defectQty) < 0) { message.warning('次品数量不能小于 0'); return false; }
    if (Number(form.productionQty) > 0 && Number(form.defectQty) > Number(form.productionQty)) {
      message.warning('次品数量不能大于生产数量');
      return false;
    }
    if (form.abnormalStart && form.abnormalEnd && dayjs(form.abnormalEnd).isBefore(dayjs(form.abnormalStart))) {
      message.warning('异常时间止不能早于异常时间起');
      return false;
    }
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
      const productionQty = Number(form.productionQty) || 0;
      const defectQty = Number(form.defectQty) || 0;
      const moldCount = calcMoldCount(form.machineType);
      const payload = {
        ...form,
        workDate: date,
        status,
        productionQty,
        qualifiedQty: Math.max(0, productionQty - defectQty),
        defectQty,
        machineHours: Number(form.machineHours) || 0,
        cavityCount: moldCount,
        moldMaterialTypes: moldCount,
        cavityBlockedCount: Number(form.cavityBlockedCount) || 0,
        moldBlockedProducts: Number(form.moldBlockedProducts) || 0,
        totalMoldShots: Number(form.totalMoldShots) || 0,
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
  const moldCount = calcMoldCount(form.machineType);
  const qualifiedQty = Math.max(0, (Number(form.productionQty) || 0) - (Number(form.defectQty) || 0));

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

      <div className="m-emp-machine-row">
        <label>
          <span>机台编码</span>
          <Input
            size="large"
            value={form.machineCode}
            placeholder="输入或选择机台编码"
            onChange={(e) => patch({ machineCode: e.target.value })}
          />
        </label>
        <button type="button" className="m-emp-add-machine" onClick={() => setNewMachineOpen(true)}>
          <PlusOutlined /> 新增机台
        </button>
      </div>

      <Spin spinning={loading}>
        <div className="m-emp-scroll">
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
                <b>物料标签与照片</b>
                <em>分别拍摄物料标签和物料照片，点击可重新拍摄</em>
              </div>
            </div>
            <input
              ref={tagPhotoInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => onPhotoPicked(e, 'materialTagPhoto')}
            />
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => onPhotoPicked(e, 'materialPhoto')}
            />
            <div className="m-emp-photo-grid">
              <div className="m-emp-photo-field">
                <div className="m-emp-photo-label">
                  <span>物料标签拍照</span>
                  {form.materialTagPhoto && (
                    <button type="button" className="m-emp-clear" onClick={() => patch({ materialTagPhoto: '' })}>删除</button>
                  )}
                </div>
                <button type="button" className="m-emp-photo-box" onClick={() => tagPhotoInputRef.current?.click()}>
                  {form.materialTagPhoto ? (
                    <img src={form.materialTagPhoto} alt="物料标签拍照" />
                  ) : (
                    <>
                      <span className="m-emp-photo-icon"><CameraOutlined /></span>
                      <em>点击拍照 / 上传</em>
                    </>
                  )}
                </button>
              </div>
              <div className="m-emp-photo-field">
                <div className="m-emp-photo-label">
                  <span>物料照片</span>
                  {form.materialPhoto && (
                    <button type="button" className="m-emp-clear" onClick={() => patch({ materialPhoto: '' })}>删除</button>
                  )}
                </div>
                <button type="button" className="m-emp-photo-box" onClick={() => photoInputRef.current?.click()}>
                  {form.materialPhoto ? (
                    <img src={form.materialPhoto} alt="物料照片" />
                  ) : (
                    <>
                      <span className="m-emp-photo-icon"><PictureOutlined /></span>
                      <em>点击拍照 / 上传</em>
                    </>
                  )}
                </button>
              </div>
            </div>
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
                <Input size="large" value={form.operator} placeholder="填写操作人员" onChange={(e) => patch({ operator: e.target.value })} />
              </label>
              <label>
                <span>设备机台号 <i>*</i></span>
                <Select
                  size="large"
                  style={{ width: '100%' }}
                  value={form.machine || undefined}
                  placeholder="选择机台"
                  options={machineOptions.map((m) => ({ label: m, value: m }))}
                  onChange={(v) => patch({ machine: v })}
                />
              </label>
              <label>
                <span>生产车间</span>
                <Select
                  size="large"
                  style={{ width: '100%' }}
                  value={form.workshop || undefined}
                  placeholder="选择生产车间"
                  options={WORKSHOPS.map((w) => ({ label: w, value: w }))}
                  onChange={(v) => patch({ workshop: v })}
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
                <span>生产线</span>
                <Input size="large" value={form.productionLine} placeholder="如 A线" onChange={(e) => patch({ productionLine: e.target.value })} />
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
                <span>机台类型</span>
                <Select
                  size="large"
                  style={{ width: '100%' }}
                  value={form.machineType || undefined}
                  placeholder="选择机台类型"
                  options={MACHINE_TYPES.map((m) => ({ label: m, value: m }))}
                  onChange={(v) => patch({ machineType: v })}
                />
              </label>
              <label>
                <span>产品名称</span>
                <Input size="large" value={form.productName} placeholder="产品名称" onChange={(e) => patch({ productName: e.target.value })} />
              </label>
              <label>
                <span>名称规格</span>
                <Input size="large" value={form.specification} placeholder="名称规格" onChange={(e) => patch({ specification: e.target.value })} />
              </label>
              <label>
                <span>物料编码</span>
                <Input size="large" value={form.materialCode} placeholder="扫码或输入物料编码" onChange={(e) => patch({ materialCode: e.target.value })} />
              </label>
              <label>
                <span>生产数量</span>
                <InputNumber
                  size="large"
                  style={{ width: '100%' }}
                  min={0}
                  precision={0}
                  value={form.productionQty}
                  onChange={(v) => patch({ productionQty: Number(v) || 0 })}
                />
              </label>
              <label>
                <span>生产数量（合格）</span>
                <Input size="large" readOnly value={qualifiedQty} className="m-emp-calc-input" />
                <em className="m-emp-field-hint">自动计算，等于生产数量 - 次品数量</em>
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
                <Input size="large" value={form.defectDesc} placeholder="如飞边、缺胶" onChange={(e) => patch({ defectDesc: e.target.value })} />
              </label>
              <label>
                <span>产品编码开始</span>
                <Input size="large" value={form.productCodeStart} placeholder="产品编码开始" onChange={(e) => patch({ productCodeStart: e.target.value })} />
              </label>
              <label>
                <span>产品编码结束</span>
                <Input size="large" value={form.productCodeEnd} placeholder="产品编码结束" onChange={(e) => patch({ productCodeEnd: e.target.value })} />
              </label>
              <label className="m-form-full">
                <span>产品编码起始标贴号（拍照留存）</span>
                <input
                  ref={labelPhotoInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => onPhotoPicked(e, 'labelPhoto')}
                />
                <div className="m-emp-label-photo-wrap">
                  <button type="button" className="m-emp-label-photo" onClick={() => labelPhotoInputRef.current?.click()}>
                    {form.labelPhoto ? (
                      <img src={form.labelPhoto} alt="产品编码起始标贴号" />
                    ) : (
                      <><PictureOutlined /> + 点击拍照留存</>
                    )}
                  </button>
                  {form.labelPhoto && (
                    <button type="button" className="m-emp-clear" onClick={() => patch({ labelPhoto: '' })}>删除</button>
                  )}
                </div>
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
                <em className="m-emp-field-hint">例如：①1+1模具生产12小时，报2个产品每产品填6小时；②1+1+1模具生产12小时，报3个产品每个产品填4小时；③出1、出1多模具按机台实际生产报工1个产品</em>
              </label>
              <label>
                <span>本物料型腔数</span>
                <Input size="large" readOnly value={moldCount} className="m-emp-calc-input" />
                <em className="m-emp-field-hint">仅显示计算结果，不支持手动填写</em>
              </label>
              <label>
                <span>本物料型腔堵孔数</span>
                <InputNumber
                  size="large"
                  style={{ width: '100%' }}
                  min={0}
                  precision={0}
                  value={form.cavityBlockedCount}
                  onChange={(v) => patch({ cavityBlockedCount: Number(v) || 0 })}
                />
                <em className="m-emp-field-hint">只计算本物料的堵孔数（不要算整个模具孔数），没有的话不填；只有出2个以上的情况下才可能需要填</em>
              </label>
              <label>
                <span>模具型物料种类数量</span>
                <Input size="large" readOnly value={moldCount} className="m-emp-calc-input" />
                <em className="m-emp-field-hint">1*1、1*2、1*4、1*8 类型为1；1+1、2+2、4+4、8+8 类型为2；1+1+1 类型为3</em>
              </label>
              <label>
                <span>模具型堵孔几种产品</span>
                <InputNumber
                  size="large"
                  style={{ width: '100%' }}
                  min={0}
                  precision={0}
                  value={form.moldBlockedProducts}
                  onChange={(v) => patch({ moldBlockedProducts: Number(v) || 0 })}
                />
                <em className="m-emp-field-hint">1+1、2+2、4+4、8+8、1+1+1 模具生产有堵孔的情况下才填写；出1和出1多出的产品不用填；填堵掉的产品种类数量，不要填孔数</em>
              </label>
              <label>
                <span>是否使用机械臂</span>
                <Select
                  size="large"
                  style={{ width: '100%' }}
                  value={form.robotArm || '否'}
                  options={ROBOT_ARMS.map((r) => ({ label: r, value: r }))}
                  onChange={(v) => patch({ robotArm: v })}
                />
              </label>
              <label className="m-form-full">
                <span>备注</span>
                <Input size="large" value={form.remark} placeholder="补充说明" onChange={(e) => patch({ remark: e.target.value })} />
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
              <label>
                <span>出模总次数</span>
                <InputNumber
                  size="large"
                  style={{ width: '100%' }}
                  min={0}
                  precision={0}
                  value={form.totalMoldShots}
                  onChange={(v) => patch({ totalMoldShots: Number(v) || 0 })}
                />
                <em className="m-emp-field-hint">一共出模总次数</em>
              </label>
              <label>
                <span>异常时间起</span>
                <Input
                  size="large"
                  type="datetime-local"
                  value={form.abnormalStart}
                  onChange={(e) => patch({ abnormalStart: e.target.value })}
                />
              </label>
              <label>
                <span>异常时间止</span>
                <Input
                  size="large"
                  type="datetime-local"
                  value={form.abnormalEnd}
                  onChange={(e) => patch({ abnormalEnd: e.target.value })}
                />
              </label>
              <label className="m-form-full">
                <span>工单码</span>
                <Input
                  size="large"
                  value={form.workOrderCode}
                  placeholder="扫描纸质工单左上角工单码"
                  onChange={(e) => patch({ workOrderCode: e.target.value })}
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

          <div className="m-emp-bottom-actions">
            <button type="button" className="m-emp-save" disabled={!!saving} onClick={() => saveRecord('草稿')}>
              <SaveOutlined /> {saving === '草稿' ? '保存中…' : '暂存挂机'}
            </button>
            <button type="button" className="m-emp-submit" disabled={!!saving} onClick={() => saveRecord('已提交')}>
              <SendOutlined /> {saving === '已提交' ? '提交中…' : '提交本机台'}
            </button>
          </div>
        </div>
        </div>
      </Spin>

      <Modal
        open={newMachineOpen}
        onCancel={() => setNewMachineOpen(false)}
        onOk={addMachine}
        okText="确认添加"
        cancelText="取消"
        centered
        width={360}
        title="新增机台"
        destroyOnClose
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 13, color: '#6a7694', fontWeight: 700 }}>机台编码</span>
          <Input
            size="large"
            value={newMachineCode}
            placeholder="如 46#"
            onChange={(e) => setNewMachineCode(e.target.value)}
            onPressEnter={addMachine}
          />
        </div>
      </Modal>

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