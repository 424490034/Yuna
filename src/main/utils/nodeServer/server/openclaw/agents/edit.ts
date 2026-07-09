import { updateAgentConfig, type AgentConfigUpdateParams } from '../../../../openclaw/utils/agent-config';
import { syncAllProviderAuthToRuntime, syncAgentModelOverrideToRuntime } from '../../../../openclaw/services/providers/provider-runtime-sync';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/* 请求体类型 */
interface AgentEditBody {
  agentId?: string;
  name?: string;
  modelRef?: string | null;
  field?: string;
  identity?: AgentConfigUpdateParams['identity'];
  subagents?: AgentConfigUpdateParams['subagents'];
  groupChat?: AgentConfigUpdateParams['groupChat'];
  skills?: string[];
  tools?: AgentConfigUpdateParams['tools'];
  thinkingDefault?: string;
  reasoningDefault?: string;
  fastModeDefault?: boolean;
  verboseDefault?: string;
  heartbeat?: AgentConfigUpdateParams['heartbeat'];
  memorySearch?: AgentConfigUpdateParams['memorySearch'];
  humanDelay?: AgentConfigUpdateParams['humanDelay'];
  runtime?: AgentConfigUpdateParams['runtime'];
  sandbox?: AgentConfigUpdateParams['sandbox'];
}

/* 更新 Agent 配置（支持名称、模型、身份、子智能体、群聊、技能等字段） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || {}) as AgentEditBody;
    const { agentId } = body;
    if (!agentId) {
      return { success: false, error: '缺少 agentId 参数' };
    }

    /* 构建更新参数 */
    const params: AgentConfigUpdateParams = { agentId };

    /* 名称更新 */
    if (body.name !== undefined) {
      params.name = body.name;
    }

    /* 模型更新 */
    if (body.modelRef !== undefined || body.field === 'model') {
      params.modelRef = body.modelRef ?? null;
    }

    /* 身份配置更新 */
    if (body.identity !== undefined) {
      params.identity = body.identity;
    }

    /* 子智能体配置更新 */
    if (body.subagents !== undefined) {
      params.subagents = body.subagents;
    }

    /* 群聊配置更新 */
    if (body.groupChat !== undefined) {
      params.groupChat = body.groupChat;
    }

    /* 技能配置更新 */
    if (body.skills !== undefined) {
      params.skills = body.skills;
    }

    /* 工具配置更新 */
    if (body.tools !== undefined) {
      params.tools = body.tools;
    }

    /* 思考级别更新 */
    if (body.thinkingDefault !== undefined) {
      params.thinkingDefault = body.thinkingDefault;
    }

    /* 推理可见性更新 */
    if (body.reasoningDefault !== undefined) {
      params.reasoningDefault = body.reasoningDefault;
    }

    /* 快速模式更新 */
    if (body.fastModeDefault !== undefined) {
      params.fastModeDefault = body.fastModeDefault;
    }

    /* 详细模式更新 */
    if (body.verboseDefault !== undefined) {
      params.verboseDefault = body.verboseDefault;
    }

    /* 心跳配置更新 */
    if (body.heartbeat !== undefined) {
      params.heartbeat = body.heartbeat;
    }

    /* 记忆搜索配置更新 */
    if (body.memorySearch !== undefined) {
      params.memorySearch = body.memorySearch;
    }

    /* 人工延迟配置更新 */
    if (body.humanDelay !== undefined) {
      params.humanDelay = body.humanDelay;
    }

    /* 运行时配置更新 */
    if (body.runtime !== undefined) {
      params.runtime = body.runtime;
    }

    /* 沙箱配置更新 */
    if (body.sandbox !== undefined) {
      params.sandbox = body.sandbox;
    }

    /* 执行更新 */
    const snapshot = await updateAgentConfig(params);

    /* 模型更新时同步 Provider 认证 */
    if (params.modelRef !== undefined) {
      try {
        await syncAllProviderAuthToRuntime();
        await syncAgentModelOverrideToRuntime(agentId);
      } catch {
        /* 同步失败不阻塞更新 */
      }
    }

    /* 触发 Gateway 重载 */
    const manager = getGatewayManager();
    if (manager.isConnected()) {
      manager.debouncedReload();
    }

    return { success: true, ...snapshot };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
