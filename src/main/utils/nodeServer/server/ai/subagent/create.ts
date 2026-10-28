// info 创建自定义子智能体
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import type { CreateCustomAgentParams } from '../../../../aiRuntime/agents/subagents/types';

type RequestType = LogicFuncProps<void, CreateCustomAgentParams>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const registry = getSubagentRegistry();
  return registry.create(body);
}
