import * as XLSX from 'xlsx';

export function exportExcel(rows: Record<string, any>[], fileName: string, sheetName = 'Sheet1') {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function num(v: any, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function fmtDateTime(v?: string | null): string {
  if (!v) return '—';
  return String(v).replace('T', ' ').slice(0, 16);
}

export function fmtDate(v?: string | null): string {
  if (!v) return '—';
  return String(v).slice(0, 10);
}