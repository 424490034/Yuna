// info 更新自定义子智能体
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import type { UpdateCustomAgentParams } from '../../../../aiRuntime/agents/subagents/types';

type RequestType = LogicFuncProps<void, UpdateCustomAgentParams>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const registry = getSubagentRegistry();
  return registry.update(body);
}
