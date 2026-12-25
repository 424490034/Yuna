/**
 * 加载预设高级参数的下拉选项常量。
 */
import type {
  LocalLlmCpuMoeMode,
  LocalLlmThinkingMode,
} from '../../../../../../../shared/localLlm/contracts';

// MoE 专家卸载选项
export const CPU_MOE_OPTIONS: Array<{ value: LocalLlmCpuMoeMode; labelKey: string }> = [
  { value: 'off', labelKey: 'llm.关闭' },
  { value: 'all', labelKey: 'llm.全部专家在 CPU' },
  { value: 'custom', labelKey: 'llm.前 N 层专家在 CPU' },
];

// 思考模式选项
export const THINKING_OPTIONS: Array<{ value: LocalLlmThinkingMode; labelKey: string }> = [
  { value: 'auto', labelKey: 'llm.自动' },
  { value: 'on', labelKey: 'llm.开启' },
  { value: 'off', labelKey: 'llm.关闭' },
];
