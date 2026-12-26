// 车间机台清单：注塑机共 64 台（1# ~ 64#），另含流水线
export const MACHINE_COUNT = 64;
export const MACHINES: string[] = [
  ...Array.from({ length: MACHINE_COUNT }, (_, i) => `${i + 1}#`),
  '流水线',
];