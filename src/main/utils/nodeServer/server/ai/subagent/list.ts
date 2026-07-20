// info 列出全部子智能体（预置 + 自定义 + 禁用状态）
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import type { SubagentListResponse } from '../../../../aiRuntime/agents/subagents/types';

type RequestType = LogicFuncProps<void, void>;

export default async function (_requestData: RequestType): Promise<SubagentListResponse> {
  const registry = getSubagentRegistry();
  await registry.load();
  return {
    agents: registry.listAll(),
    builtinStates: registry.getBuiltinStates(),
  };
}