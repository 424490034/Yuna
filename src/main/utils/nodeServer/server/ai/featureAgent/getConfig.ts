// info 读取 Feature Agent 配置（claude_permission_mode 等）
// info 供前端 executionModeTool 回显当前执行模式
import type { LogicFuncProps } from '../../../router';
import { agentDataService } from '../../../../../data/services/AgentService';
import { normalizeClaudePermissionMode } from '../../../../aiRuntime/runtimes/claudeCode/normalizeClaudePermissionMode';

// info 读取请求体
interface GetFeatureAgentConfigBody {
  // info Agent ID（featureType，如 'edge'）
  agentId: string;
}

type RequestType = LogicFuncProps<void, GetFeatureAgentConfigBody>;

export default async function (requestData: RequestType) {
  const { agentId } = requestData.requestBody.body;

  if (typeof agentId !== 'string' || !agentId.trim()) {
    return { success: false, error: 'agentId 参数缺失' };
  }

  // info 从本地 SQLite agentTable 读取配置（不存在时返回默认值，不视为错误）
  const existing = await agentDataService.getAgent(agentId);
  const configuration = existing?.configuration ?? {};
  const claudePermissionMode = normalizeClaudePermissionMode(
    configuration.claude_permission_mode,
  );

  return {
    success: true,
    agent: {
      id: agentId,
      name: agentId,
      configuration: {
        ...configuration,
        claude_permission_mode: claudePermissionMode,
      },
    },
  };
}
