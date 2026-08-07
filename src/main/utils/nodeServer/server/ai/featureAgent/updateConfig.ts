// info 更新主 Agent 配置（权限子模式等）
import type { LogicFuncProps } from '../../../router';
import { agentDataService } from '../../../../../data/services/AgentService';
import { getAgentSessionRuntimeService } from '../../../../aiRuntime/agentSession/AgentSessionRuntimeService';
import { getClaudeCodeAgent } from '../../../../aiRuntime/runtimes/claudeCode/claudeCodeAgentRegistry';
import { normalizeClaudePermissionMode } from '../../../../aiRuntime/runtimes/claudeCode/normalizeClaudePermissionMode';

// info 更新主 Agent 配置请求体
export interface UpdateFeatureAgentConfigParams {
  // info Agent ID（featureType，如 'edge'）
  agentId: string;
  // info 待更新的配置片段（浅合并到 configuration）
  config: {
    // info 内层 Claude 权限子模式（5 档）
    claudePermissionMode?: string;
    // info 外层权限模式（default|plan）
    permissionMode?: string;
  };
}

type RequestType = LogicFuncProps<void, UpdateFeatureAgentConfigParams>;

export default async function (requestData: RequestType) {
  const { body } = requestData.requestBody;
  const { agentId, config } = body;

  // info 规范化内层权限子模式（非法值降级到 default）
  const claudePermissionMode = normalizeClaudePermissionMode(
    config.claudePermissionMode,
  );

  // info 读取现有 Agent 配置，浅合并更新字段（记录不存在时按 featureType 创建）
  const existing = await agentDataService.getAgent(agentId);
  const mergedConfiguration = {
    ...(existing?.configuration ?? {}),
    ...(config.claudePermissionMode !== undefined
      ? { claude_permission_mode: claudePermissionMode }
      : {}),
    ...(config.permissionMode !== undefined
      ? { permissionMode: config.permissionMode }
      : {}),
  };

  if (existing) {
    await agentDataService.updateAgent(agentId, {
      configuration: mergedConfiguration,
    });
  } else {
    await agentDataService.createAgent({
      id: agentId,
      name: agentId,
      configuration: mergedConfiguration,
    });
  }

  // info 热更新活跃的 ClaudeCodeAgent 实例（运行中切换立即生效）
  if (config.claudePermissionMode !== undefined) {
    const activeAgent = getClaudeCodeAgent(agentId);
    if (activeAgent) {
      try {
        await activeAgent.reconcile(claudePermissionMode);
      } catch (error) {
        // info 热更新失败不影响配置持久化结果，仅记录警告
        // eslint-disable-next-line no-console
        console.warn('[featureAgent/updateConfig] 热更新 ClaudeCodeAgent 失败', {
          agentId,
          error,
        });
      }
    }
  }

  // info 通知 AgentSessionRuntimeService 配置已变更（对 agent session 会话生效）
  // info 异步执行不阻塞 handler 返回，失败仅记录日志
  void getAgentSessionRuntimeService()
    .notifyAgentUpdatedByAgentId(agentId, {
      permissionMode: claudePermissionMode,
    })
    .catch((error) => {
      // info 通知失败不影响配置更新结果，仅记录警告
      // eslint-disable-next-line no-console
      console.warn(
        '[featureAgent/updateConfig] 通知 AgentSessionRuntimeService 失败',
        { agentId, error },
      );
    });

  return { success: true };
}
