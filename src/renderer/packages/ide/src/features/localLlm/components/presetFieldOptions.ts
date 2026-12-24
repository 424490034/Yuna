/**
 * 加载预设高级参数的下拉选项常量。
 */
import type {
  LocalLlmCpuMoeMode,
  LocalLlmThinkingMode,
} from '../../../../../../../shared/localLlm/contracts';

// MoE 专家卸载选项
export const CPU_MOE_OPTIONS: Array<{ value: LocalLlmCpuMoeMode; label: string }> = [
  { value: 'off', label: '关闭' },
  { value: 'all', label: '全部专家在 CPU' },
  { value: 'custom', label: '前 N 层专家在 CPU' },
];

// 思考模式选项
export const THINKING_OPTIONS: Array<{ value: LocalLlmThinkingMode; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 'on', label: '开启' },
  { value: 'off', label: '关闭' },
];
