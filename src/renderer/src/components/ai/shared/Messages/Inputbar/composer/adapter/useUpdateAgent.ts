// info Agent 配置更新 hook（双体系适配）
// info 支持两类 aiRuntime Agent：
// info 1. featureType 内置 Agent — 走 /ai/feature-agent/update-config，写 configuration.claude_permission_mode
// info 2. 自定义/预置子智能体（custom:xxx / builtin:xxx）— 走 /ai/subagent/update，写顶层 permissionMode
// info 统一入参 permission_mode，内部按体系分发

import { useCallback } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';
import { isFeatureTypeAgent } from './useAgent';

// info 统一更新参数
interface AgentUpdateParams {
  // info Agent ID（featureType 或 custom:xxx / builtin:xxx）
  agentId: string;
  // info 权限模式（5 档：default/acceptEdits/bypassPermissions/plan/auto）
  permission_mode?: string;
  [key: string]: unknown;
}

export function useUpdateAgent(): {
  updateAgent: (params: AgentUpdateParams) => Promise<boolean>;
  isLoading: boolean;
} {
  // info featureAgent 体系：/ai/feature-agent/update-config
  const [featureRes, runFeature] = useRequest<
    { success: boolean },
    { agentId: string; config: Record<string, unknown> }
  >(
    { url: NodeIPCServerUrl.FeatureAgentUpdateConfig, method: 'post' },
    { manual: true },
  );

  // info subagent 体系：/ai/subagent/update（patch.permissionMode）
  const [subRes, runSub] = useRequest<
    { success?: boolean; error?: string },
    { agentId: string; patch: Record<string, unknown> }
  >(
    { url: NodeIPCServerUrl.SubagentUpdate, method: 'post' },
    { manual: true },
  );

  const updateAgent = useCallback(
    async (params: AgentUpdateParams): Promise<boolean> => {
      const { agentId, permission_mode, ...rest } = params;
      if (!agentId) return false;

      try {
        if (isFeatureTypeAgent(agentId)) {
          // info featureType 内置 Agent：写 configuration.claude_permission_mode
          const featureConfig: Record<string, unknown> = {
            ...(rest.config as Record<string, unknown> | undefined),
          };
          if (permission_mode !== undefined) {
            featureConfig.claudePermissionMode = permission_mode;
          }
          const featureRes = await runFeature({
            data: { agentId, config: featureConfig },
          });
          return featureRes?.data?.success === true;
        }

        // info subagent 体系：写顶层 permissionMode
        const patch: Record<string, unknown> = { ...rest };
        if (permission_mode !== undefined) {
          patch.permissionMode = permission_mode;
        }
        const subRes = await runSub({ data: { agentId, patch } });
        return subRes?.data?.success !== false;
      } catch {
        return false;
      }
    },
    [runFeature, runSub],
  );

  // info 统一 loading 状态（任一体系请求进行中即为 loading）
  const isLoading =
    (featureRes?.loading ?? false) || (subRes?.loading ?? false);

  return { updateAgent, isLoading };
}
