// info Edge AI 消息分支接口：仅供旧 V2ChatContent 的兄弟分支操作使用
// info 旧 SSE/非流式对话与旧会话链已随 Edge yuna 迁移移除
import { useCallback } from 'react';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  EdgeCreateSiblingRequest,
  EdgeCreateSiblingResponse,
  EdgeSetActiveBranchRequest,
  EdgeSetActiveBranchResponse,
} from '../../../../main/utils/nodeServer/server/edge/ai/messages';

// info Edge AI 创建兄弟分支消息（regenerate / resend 时使用）
export const useEdgeAIMessagesCreateSibling = () => {
  const [data, fetch] = useRequest<
    { data: EdgeCreateSiblingResponse },
    EdgeCreateSiblingRequest
  >(
    {
      url: NodeIPCServerUrl.EdgeAIMessagesCreateSibling,
      method: 'post',
    },
    { manual: true },
  );

  const createSibling = useCallback(
    async (params: EdgeCreateSiblingRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, createSibling };
};

// info Edge AI 设置活跃分支（切换分支时使用）
export const useEdgeAIMessagesSetActiveBranch = () => {
  const [data, fetch] = useRequest<
    { data: EdgeSetActiveBranchResponse },
    EdgeSetActiveBranchRequest
  >(
    {
      url: NodeIPCServerUrl.EdgeAIMessagesSetActiveBranch,
      method: 'post',
    },
    { manual: true },
  );

  const setActiveBranch = useCallback(
    async (params: EdgeSetActiveBranchRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, setActiveBranch };
};
