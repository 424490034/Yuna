// info 更新预置子智能体配置（通过 builtinOverride 覆盖层）
import type { LogicFuncProps } from '../../../router';
import { loadOverrides, setOverride, getMergedConfig } from '../../../../aiRuntime/agents/subagents/builtinOverride';
import type { AgentConfig } from '../../../../aiRuntime/agents/subagents/types';
import { rebuildMastra } from '../../../../aiRuntime/mastra/mastraInstance';

type RequestType = LogicFuncProps<void, { agentId: string; patch: Partial<AgentConfig> }>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  // info 确保覆盖层缓存已初始化
  await loadOverrides();
  // info 先校验预置子智能体是否存在（防止无效 ID 写入脏数据）
  const merged = getMergedConfig(body.agentId);
  if (!merged) {
    throw new Error('预置子智能体不存在');
  }
  // info 写入覆盖层
  await setOverride(body.agentId, body.patch);
  // info 重建 Mastra 实例以应用覆盖配置
  await rebuildMastra();
  return merged;
}