// info Agent 会话加载与更新 hook
// info 对接 openclaw sessions 端点：detail 获取会话主体，summaries 补全 workspacePath

import { useCallback, useEffect, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

// info Agent 会话实体
export interface AgentSession {
  // info 会话唯一标识
  key: string;
  // info 关联 Agent ID
  agentId?: string;
  // info 工作区路径（来自会话摘要）
  workspacePath?: string | null;
  // info 会话标签
  label?: string;
}

// info 会话详情响应
interface SessionDetailResponse {
  success?: boolean;
  result?: unknown;
  error?: string;
}

// info 会话摘要响应
interface SessionSummaryResponse {
  success?: boolean;
  summaries?: Array<{ sessionKey: string; workspacePath: string | null }>;
  error?: string;
}

// info 会话更新参数
export interface UpdateAgentSessionParams {
  // info 会话唯一标识
  sessionKey: string;
  // info 关联 Agent ID（切换 Agent 时使用）
  agentId?: string;
  // info 模型覆盖
  model?: string | null;
  // info 会话标签
  label?: string;
}

// info 加载 Agent 会话（detail + summaries 组合）
export function useAgentSession(sessionId: string | null): {
  session: AgentSession | null;
  isLoading: boolean;
} {
  const [detailRes, detailRun] = useRequest<SessionDetailResponse, { sessionKey: string }>(
    {
      url: NodeIPCServerUrl.OpenClawSessionsDetail,
      method: 'post',
    },
    { manual: true },
  );
  const [summaryRes, summaryRun] = useRequest<
    SessionSummaryResponse,
    { sessionKeys: string[] }
  >(
    {
      url: NodeIPCServerUrl.OpenClawSessionsSummaries,
      method: 'post',
    },
    { manual: true },
  );
  const [session, setSession] = useState<AgentSession | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;

    // info 并行拉取会话详情与摘要
    const load = async (): Promise<void> => {
      try {
        const [detailAxios, summaryAxios] = await Promise.all([
          detailRun({ data: { sessionKey: sessionId } }),
          summaryRun({ data: { sessionKeys: [sessionId] } }),
        ]);
        if (cancelled) return;

        const detail = detailAxios?.data?.result as Record<string, unknown> | undefined;
        if (!detail) return;

        // info 从摘要提取工作区路径
        const summary = summaryAxios?.data?.summaries?.find(
          (item) => item.sessionKey === sessionId,
        );

        setSession({
          key: sessionId,
          agentId: typeof detail.agentId === 'string' ? detail.agentId : undefined,
          workspacePath: summary?.workspacePath ?? null,
          label: typeof detail.label === 'string' ? detail.label : undefined,
        });
      } catch {
        // info 加载失败静默降级，session 保持 null
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  return { session, isLoading: detailRes?.loading ?? summaryRes?.loading ?? false };
}

// info 更新 Agent 会话属性
export function useUpdateAgentSession(): {
  updateSession: (params: UpdateAgentSessionParams) => Promise<boolean>;
  isLoading: boolean;
} {
  const [res, run] = useRequest<{ success: boolean; error?: string }, UpdateAgentSessionParams>(
    {
      url: NodeIPCServerUrl.OpenClawSessionsPatch,
      method: 'post',
    },
    { manual: true },
  );

  const updateSession = useCallback(
    async (params: UpdateAgentSessionParams): Promise<boolean> => {
      try {
        const axiosRes = await run({ data: params });
        return axiosRes?.data?.success === true;
      } catch {
        return false;
      }
    },
    [run],
  );

  return { updateSession, isLoading: res?.loading ?? false };
}
