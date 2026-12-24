import type { ThemeConfig } from 'antd';

// 品牌色集中配置：修改这里即可整体换色
export const BRAND_PRIMARY = '#6366f1';
export const BRAND_ACCENT = '#8b5cf6';

export const appTheme: ThemeConfig = {
  token: {
    colorPrimary: BRAND_PRIMARY,
    colorSuccess: '#0e9f7a',
    colorWarning: '#d98a1c',
    colorError: '#e25463',
    colorInfo: BRAND_PRIMARY,
    borderRadius: 10,
    fontSize: 14,
    colorBgLayout: '#f7f8fc',
    colorText: '#1f2942',
    colorTextSecondary: '#6c7890',
    colorBorder: '#e5e9f2',
    colorBorderSecondary: '#eef1f7',
    fontFamily: '"HarmonyOS Sans SC", "MiSans", "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  components: {
    Layout: { headerHeight: 68, headerPadding: '0 26px', siderBg: '#fbfcff', headerBg: 'rgba(255,255,255,.82)', bodyBg: '#f7f8fc' },
    Menu: {
      itemBg: 'transparent',
      subMenuItemBg: 'transparent',
      itemColor: '#56637b',
      itemHoverColor: '#27324d',
      itemHoverBg: '#f1f4fb',
      itemSelectedBg: '#eef0ff',
      itemSelectedColor: '#4f46e5',
      itemBorderRadius: 12,
      itemHeight: 42,
      itemMarginBlock: 4,
      itemMarginInline: 4,
    },
    Table: {
      headerBg: '#f7f8fd',
      headerColor: '#66728a',
      rowHoverBg: '#f8f9ff',
      cellPaddingBlockSM: 8,
      cellPaddingInlineSM: 10,
      borderColor: '#f0f2f8',
    },
    Card: { paddingLG: 18 },
    Button: { controlHeight: 36, borderRadius: 10, fontWeight: 600 },
    Modal: { borderRadiusLG: 22 },
    Input: { controlHeight: 36, borderRadius: 10 },
    Select: { controlHeight: 36, borderRadius: 10 },
  },
};