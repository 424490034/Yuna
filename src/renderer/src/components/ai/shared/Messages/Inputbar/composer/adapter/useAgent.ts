// info Agent 配置读取 hook
// info 调用 /openclaw/agents/detail 获取 Agent 配置

import { useEffect, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

export interface AgentConfig {
  id: string;
  name: string;
  configuration?: {
    permission_mode?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface AgentDetailResponse {
  success?: boolean;
  agent?: AgentConfig;
  error?: string;
}

export function useAgent(agentId: string | null): {
  agent: AgentConfig | null;
  isLoading: boolean;
} {
  const [res, run] = useRequest<AgentDetailResponse, { agentId: string }>({
    url: NodeIPCServerUrl.OpenClawAgentsDetail,
    method: 'post',
  }, { manual: true });
  const [agent, setAgent] = useState<AgentConfig | null>(null);

  useEffect(() => {
    if (!agentId) return;
    let cancelled = false;
    run({ data: { agentId } }).then((axiosRes) => {
      if (!cancelled && axiosRes?.data?.agent) {
        setAgent(axiosRes.data.agent);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  return { agent, isLoading: res?.loading ?? false };
}