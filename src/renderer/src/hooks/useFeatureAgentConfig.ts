import { useState, useCallback } from 'react';
import { useRequest } from './useRequest';
import { NodeIPCServerUrl } from '../consts/request';

export interface AgentConfig {
  permissionMode: 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan' | 'auto';
  claudePermissionMode?: 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan' | 'auto';
}

interface UseFeatureAgentConfigReturn {
  config: AgentConfig;
  updateConfig: (partial: Partial<AgentConfig>) => Promise<void>;
  loading: boolean;
}

export function useFeatureAgentConfig(agentId: string): UseFeatureAgentConfigReturn {
  const [config, setConfig] = useState<AgentConfig>({
    permissionMode: 'default',
  });

  const [{ loading }, trigger] = useRequest<{ success: boolean }, { agentId: string; config: Partial<AgentConfig> }>({
    url: NodeIPCServerUrl.FeatureAgentUpdateConfig,
    method: 'post',
  });

  const updateConfig = useCallback(
    async (partial: Partial<AgentConfig>) => {
      await trigger({ data: { agentId, config: partial } });
      setConfig((prev) => ({ ...prev, ...partial }));
    },
    [agentId, trigger],
  );

  return { config, updateConfig, loading };
}