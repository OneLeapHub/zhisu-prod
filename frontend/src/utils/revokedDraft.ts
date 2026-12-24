import type { PlanItem } from '../types';

export interface RevokedDraft {
  date: string;
  planNo: string;
  savedAt: string;
  items: PlanItem[];
}

const keyOf = (date: string) => `zhisu_revoked_draft_${date}`;

export function saveRevokedDraft(date: string, planNo: string, items: PlanItem[]) {
  try {
    const payload: RevokedDraft = {
      date,
      planNo: planNo || '',
      savedAt: new Date().toISOString(),
      items: items.map((it) => ({ ...it, planStatus: '草稿' })),
    };
    sessionStorage.setItem(keyOf(date), JSON.stringify(payload));
  } catch {
    // sessionStorage 不可用时忽略，页面仍会通过跳转进入排产编制
  }
}

export function readRevokedDraft(date: string): RevokedDraft | null {
  try {
    const raw = sessionStorage.getItem(keyOf(date));
    if (!raw) return null;
    const data = JSON.parse(raw) as RevokedDraft;
    if (!data || !Array.isArray(data.items) || data.items.length === 0) return null;
    return data;
  } catch {
    return null;
  }
}

export function clearRevokedDraft(date: string) {
  try {
    sessionStorage.removeItem(keyOf(date));
  } catch {
    // ignore
  }
}