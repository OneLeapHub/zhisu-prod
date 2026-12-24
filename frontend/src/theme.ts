import type { ThemeConfig } from 'antd';

// 品牌色集中配置：修改这里即可整体换色
export const BRAND_PRIMARY = '#0f5c8c';
export const BRAND_ACCENT = '#14866d';

export const appTheme: ThemeConfig = {
  token: {
    colorPrimary: BRAND_PRIMARY,
    colorSuccess: '#14866d',
    colorWarning: '#d97706',
    colorError: '#c2413b',
    colorInfo: BRAND_PRIMARY,
    borderRadius: 4,
    fontSize: 13,
    colorBgLayout: '#eef2f5',
    fontFamily: '"Microsoft YaHei", "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  components: {
    Layout: { headerHeight: 52, headerPadding: '0 16px', siderBg: '#0d2b3e', headerBg: '#ffffff' },
    Menu: { darkItemBg: '#0d2b3e', darkSubMenuItemBg: '#092230', darkItemSelectedBg: '#0f5c8c' },
    Table: { headerBg: '#f0f5f8', headerColor: '#17384d', cellPaddingBlockSM: 5, cellPaddingInlineSM: 8 },
    Card: { paddingLG: 14 },
  },
};