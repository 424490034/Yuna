import { createAgent } from '../../../../openclaw/utils/agent-config';
import { syncAllProviderAuthToRuntime } from '../../../../openclaw/services/providers/provider-runtime-sync';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/* 身份配置类型 */
interface IdentityConfig {
  name?: string;
  theme?: string;
  emoji?: string;
  avatar?: string;
}

/* 创建 Agent 请求体类型 */
interface CreateAgentBody {
  name?: string;
  inheritWorkspace?: boolean;
  identity?: IdentityConfig;
}

/**
 * 创建 Agent（本地配置写入 + 同步 Provider 凭证到运行时 + 触发 Gateway 重载）
 * @param props - 请求参数，包含 Agent 名称、是否继承工作区配置和身份配置
 * @returns 创建结果，包含成功状态和 Agent 快照信息
 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = requestBody.body as CreateAgentBody;
    const name = String(body.name || 'Agent');
    const snapshot = await createAgent(name, {
      inheritWorkspace: body.inheritWorkspace,
      identity: body.identity,
    });
    syncAllProviderAuthToRuntime().catch(() => {});
    const manager = getGatewayManager();
    manager.debouncedReload();
    return { success: true, ...snapshot };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

