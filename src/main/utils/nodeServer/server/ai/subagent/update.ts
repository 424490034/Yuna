// info 更新自定义子智能体
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import type { UpdateCustomSubagentParams } from '../../../../aiRuntime/agents/subagents/types';
import { rebuildMastra } from '../../../../aiRuntime/mastra/mastraInstance';

type RequestType = LogicFuncProps<void, UpdateCustomSubagentParams>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const registry = getSubagentRegistry();
  const agent = await registry.updateCustom(body);
  await rebuildMastra();
  return { agent };
}
