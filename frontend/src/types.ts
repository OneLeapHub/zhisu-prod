export type Role = 'SUPERVISOR' | 'STAT' | 'ADMIN' | 'MANAGER' | 'VIEWER' | 'EMPLOYEE' | 'SALES';

export interface User {
  id: number;
  username: string;
  identityKey?: string;
  displayName: string;
  role: Role;
  department?: string;
  avatar?: string;
  authMode?: string;
}

export interface LoginResult {
  token: string;
  expiresIn: number;
  user: User;
  authMode?: string;
}

export interface PlanItem {
  id?: number;
  planId?: number;
  rowId: string;
  woId?: string;
  woNo: string;
  machine: string;
  machineState: string;
  name: string;
  material: string;
  finishedState?: string;
  spec?: string;
  qty: number;
  reqQty: number;
  planDate?: string;
  startDate?: string;
  releaseDate?: string;
  sales?: string;
  customer?: string;
  mold?: string;
  process?: string;
  remark?: string;
  planStatus?: string;
  sortOrder?: number;
}

export interface ProductionPlan {
  id?: number;
  planNo?: string;
  date: string;
  planDate?: string;
  status: string;
  publishedAt?: string;
  createdBy?: string;
  items: PlanItem[];
}

export interface PlanWo {
  id?: number;
  planWoNo: string;
  name: string;
  material: string;
  finished: string;
  spec: string;
  qty: number;
  startDate?: string;
  releaseDate?: string;
  sales?: string;
  customer?: string;
  mold?: string;
  workshop?: string;
  process?: string;
  remark?: string;
  cavities?: number;
  planRemark?: string;
}

export interface WorkOrder {
  id?: number;
  orderNo: string;
  customer?: string;
  mold?: string;
  material?: string;
  name: string;
  model?: string;
  orderDate?: string;
  reqQty: number;
  startDate?: string;
  actualStartDate?: string;
  finishDate?: string;
  doneQty: number;
  status: string;
  sales?: string;
  process?: string;
  workshop?: string;
  cavities?: number;
  remark?: string;
  planRemark?: string;
}

export interface ReportRow {
  id: string;
  machine: string;
  state: string;
  operator: string;
  material: string;
  product: string;
  orderDate: string;
  orderQty: number;
  orderDates?: string[];
  orders?: { key?: string; date: string; qty: number; remain?: number; woNo?: string; name?: string; material?: string }[];
  today: number;
  shift: string;
  daily: Record<string, number | null>;
}

export interface CurrentReport {
  id?: number;
  reportDate?: string;
  date?: string;
  version: number;
  status: string;
  publishedAt?: string;
  publishedBy?: string;
  updatedAt?: string;
  rows: ReportRow[];
  dirty?: boolean;
}

export interface AttendanceCellData {
  status: string;
  hours: number;
  report: number;
  remark: string;
  orders: any[];
  manual: boolean;
}

export interface AttendanceResponse {
  month: string;
  data: Record<string, Record<string, Record<string, AttendanceCellData>>>;
  names: Record<string, string>;
  std: Record<string, number>;
  savedAt: string;
  feishuLastSync: string;
}

export interface WorkLogRow {
  id?: number;
  rowKey?: string;
  logDate?: string;
  machine: string;
  state: string;
  operator: string;
  woNo: string;
  started: boolean | number;
  startTime: string;
}

export interface ArchiveItem {
  id: string;
  name?: string;
  materialName?: string;
  changes?: any[];
  [key: string]: any;
}

export interface QtyChange {
  id: number;
  planDate: string;
  rowId: string;
  woNo: string;
  productName: string;
  machine: string;
  beforeQty: number;
  deltaQty: number;
  afterQty: number;
  reason?: string;
  remark?: string;
  basisType?: string;
  basisText?: string;
  basisImg?: string;
  changedBy?: string;
  changedAt?: string;
}

export interface SyncLogResult {
  id?: number;
  syncLogId?: number;
  totalCount?: number;
  syncedAt?: string;
  syncedCount?: number;
  feishuLastSync?: string;
}