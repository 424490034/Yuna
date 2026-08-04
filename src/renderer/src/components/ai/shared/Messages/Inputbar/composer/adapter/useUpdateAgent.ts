// info Agent 配置更新 hook
// info 调用 /openclaw/agents/edit 更新 Agent 配置

import { useCallback } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

interface AgentEditParams {
  agentId: string;
  permission_mode?: string;
  [key: string]: unknown;
}

interface AgentEditResponse {
  success?: boolean;
  error?: string;
}

export function useUpdateAgent(): {
  updateAgent: (params: AgentEditParams) => Promise<boolean>;
  isLoading: boolean;
} {
  const [res, run] = useRequest<AgentEditResponse, AgentEditParams>({
    url: NodeIPCServerUrl.OpenClawAgentsEdit,
    method: 'post',
  }, { manual: true });

  const updateAgent = useCallback(
    async (params: AgentEditParams): Promise<boolean> => {
      try {
        const axiosRes = await run({ data: params });
        return axiosRes?.data?.success === true;
      } catch {
        return false;
      }
    },
    [run],
  );

  return { updateAgent, isLoading: res?.loading ?? false };
}