// info Terminal Tool Failure Feature
// info  src/main/utils/aiHelper/ai/feature/terminalToolFailureFeature.ts
// info 当可信本地工具报告重试无法成功时，在当前步边界结束循环

import type { StepResult, StopCondition, ToolSet } from 'ai';

import type { RequestFeature } from './RequestFeature';

// info 工具结果的最小契约
interface ToolResultLike {
  // info 是否由 Provider 执行（Provider 执行的工具跳过终端失败检测）
  providerExecuted?: boolean;
  // info 工具输出
  output?: unknown;
}

// info 从最后一步提取工具结果数组
function extractToolResults(
  step: StepResult<ToolSet> | undefined,
): ToolResultLike[] {
  if (!step) return [];

  // info StepResult 的 toolResults 字段可能不存在于所有变体
  const toolResults = (step as unknown as Record<string, unknown>)
    .toolResults;
  if (!Array.isArray(toolResults)) return [];

  return toolResults as ToolResultLike[];
}

// info 判断工具输出是否为终端失败（不可重试）
function isTerminalFailure(output: unknown): boolean {
  if (output == null || typeof output !== 'object') return false;
  const obj = output as Record<string, unknown>;

  return obj.terminal === true;
}

// info 终端工具失败停止条件
// info 检查最后一步的工具结果是否包含不可重试的终端失败
const stopOnTerminalToolFailure: StopCondition<ToolSet> = ({ steps }) => {
  const lastStep = steps[steps.length - 1];
  const toolResults = extractToolResults(lastStep);
  if (toolResults.length === 0) return false;

  return toolResults.some((result) => {
    if (result.providerExecuted) return false;

    return isTerminalFailure(result.output);
  });
};

// info Terminal Tool Failure Feature - 始终激活，贡献终端失败停止条件
export const terminalToolFailureFeature: RequestFeature = {
  name: 'terminal-tool-failure',

  // info 贡献终端失败停止条件
  contributeStopConditions: () => [stopOnTerminalToolFailure],
};
