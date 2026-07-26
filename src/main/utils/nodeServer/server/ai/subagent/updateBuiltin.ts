// info 更新预置子智能体配置（通过 builtinOverride 覆盖层）
import type { LogicFuncProps } from '../../../router';
import { loadOverrides, setOverride, getMergedConfig } from '../../../../aiRuntime/agents/subagents/builtinOverride';
import type { AgentConfig } from '../../../../aiRuntime/agents/subagents/types';
import { rebuildMastra } from '../../../../aiRuntime/mastra/mastraInstance';
import { getAgentSessionRuntimeService } from '../../../../aiRuntime/agentSession/AgentSessionRuntimeService';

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

  // info 通知 AgentSessionRuntimeService 配置已变更
  // info 优先使用 patch 中的 permissionMode，否则使用合并后的值
  // info 异步执行不阻塞 handler 返回，失败仅记录日志
  const permissionMode = body.patch.permissionMode ?? merged.permissionMode;
  void getAgentSessionRuntimeService()
    .notifyAgentUpdatedByAgentId(body.agentId, { permissionMode })
    .catch((error) => {
      // info 通知失败不影响配置更新结果，仅记录警告
      // eslint-disable-next-line no-console
      console.warn('[subagent/updateBuiltin] 通知 AgentSessionRuntimeService 失败', {
        agentId: body.agentId,
        error,
      });
    });

  return merged;
}
