// info 删除自定义子智能体
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';

type RequestType = LogicFuncProps<void, { agentId: string }>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const registry = getSubagentRegistry();
  await registry.deleteCustom(body.agentId);
  return { success: true };
}
