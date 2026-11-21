import type { Phase7Domain } from '../types';

/** 七期基线域权重。 */
export const DOMAINS: Phase7Domain[] = [
  { id: 'core', title: '核心运行时', weight: 40, baselinePercent: 100, targetPercent: 100 },
  { id: 'ide', title: 'IDE 扩展', weight: 25, baselinePercent: 96, targetPercent: 99 },
  { id: 'browser', title: '浏览器引擎', weight: 15, baselinePercent: 92, targetPercent: 98 },
  { id: 'cli', title: 'CLI/TUI/Headless', weight: 10, baselinePercent: 10, targetPercent: 90 },
  { id: 'special', title: '专业工具/本地模型', weight: 10, baselinePercent: 5, targetPercent: 92 },
];
