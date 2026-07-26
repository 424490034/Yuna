// info 更新自定义子智能体
import type { LogicFuncProps } from '../../../router';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import type { UpdateCustomAgentParams } from '../../../../aiRuntime/agents/subagents/types';
import { rebuildMastra } from '../../../../aiRuntime/mastra/mastraInstance';
import { getAgentSessionRuntimeService } from '../../../../aiRuntime/agentSession/AgentSessionRuntimeService';

type RequestType = LogicFuncProps<void, UpdateCustomAgentParams>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const registry = getSubagentRegistry();
  const agent = await registry.update(body);
  await rebuildMastra();

  // info 通知 AgentSessionRuntimeService 配置已变更
  // info 触发活跃会话的 reconcile 热更新或连接重建
  // info 异步执行不阻塞 handler 返回，失败仅记录日志
  void getAgentSessionRuntimeService()
    .notifyAgentUpdatedByAgentId(body.agentId, {
      permissionMode: agent.permissionMode,
    })
    .catch((error) => {
      // info 通知失败不影响配置更新结果，仅记录警告
      // eslint-disable-next-line no-console
      console.warn('[subagent/update] 通知 AgentSessionRuntimeService 失败', {
        agentId: body.agentId,
        error,
      });
    });

  return agent;
}
