/**
 * Reverse Engineering 会话导出与列表用的常量。
 */
import type { ReSessionSummary } from '../../../../../../../../shared/localLlm/re';

// 评定选项
export const OUTCOME_OPTIONS: { value: ReSessionSummary['outcome']; label: string }[] = [
  { value: 'unrated', label: '未评定' },
  { value: 'solved', label: '已解决' },
  { value: 'partial', label: '部分解决' },
  { value: 'failed', label: '失败' },
];
