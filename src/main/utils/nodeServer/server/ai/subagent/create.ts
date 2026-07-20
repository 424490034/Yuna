// info 创建自定义子智能体
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import type { CreateCustomAgentParams } from '../../../../aiRuntime/agents/subagents/types';
import { rebuildMastra } from '../../../../aiRuntime/mastra/mastraInstance';

type RequestType = LogicFuncProps<void, CreateCustomAgentParams>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const registry = getSubagentRegistry();
  const agent = await registry.create(body);
  await rebuildMastra();
  return agent;
}