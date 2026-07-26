// info 启用/禁用预置子智能体
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import { rebuildMastra } from '../../../../aiRuntime/mastra/mastraInstance';
import { getAgentSessionRuntimeService } from '../../../../aiRuntime/agentSession/AgentSessionRuntimeService';

type RequestType = LogicFuncProps<void, { agentId: string; enabled: boolean }>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const registry = getSubagentRegistry();
  await registry.toggleBuiltin(body.agentId, body.enabled);
  await rebuildMastra();

  // info 通知 AgentSessionRuntimeService 配置已变更
  // info toggle 仅改变启用状态，不传 permissionMode（避免触发无意义的 reconcile）
  // info 当前通知对活跃会话无副作用，保留调用以支持未来扩展
  // info 异步执行不阻塞 handler 返回，失败仅记录日志
  void getAgentSessionRuntimeService()
    .notifyAgentUpdatedByAgentId(body.agentId)
    .catch((error) => {
      // info 通知失败不影响 toggle 结果，仅记录警告
      // eslint-disable-next-line no-console
      console.warn('[subagent/toggleBuiltin] 通知 AgentSessionRuntimeService 失败', {
        agentId: body.agentId,
        error,
      });
    });

  return { agentId: body.agentId, enabled: body.enabled };
}
