// info 启用/禁用预置子智能体
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import { rebuildMastra } from '../../../../aiRuntime/mastra/mastraInstance';

type RequestType = LogicFuncProps<void, { agentId: string; enabled: boolean }>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const registry = getSubagentRegistry();
  await registry.toggleBuiltin(body.agentId, body.enabled);
  await rebuildMastra();
  return { agentId: body.agentId, enabled: body.enabled };
}
