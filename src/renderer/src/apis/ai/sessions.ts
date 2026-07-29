// info 通用 AI 会话管理 Hooks — 通过 featureType 区分不同 Feature（Edge/Terminal/Desktop/Wallpaper）
// info 所有 Feature 共用同一套 API，只需传入 featureType 即可

import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import { useCallback } from 'react';

// info 会话列表 Hook（manual: false 自动请求，body 通过 config.data 传入）
export const useAISessions = (_featureType: string) =>
  useRequest<
    { data: { sessions: Array<{ id: string; title: string; lastActiveAt: number; messageCount: number }> } },
    { featureType: string }
  >(
    {
      url: NodeIPCServerUrl.AISessionsList,
      method: 'post',
    },
    { manual: true },
  );

// info 会话详情 Hook（按需拉取）
export const useAISession = () => {
  const [, fetch] = useRequest<
    { data: { meta: unknown; messages: Array<{ role: string; content: string }> | null } },
    { featureType: string; conversationId: string }
  >(
    {
      url: NodeIPCServerUrl.AISessionsGet,
      method: 'post',
    },
    { manual: true },
  );

  const getSession = useCallback(
    async (featureType: string, conversationId: string) =>
      fetch({ data: { featureType, conversationId } }),
    [fetch],
  );

  return { getSession };
};

// info 新建会话 Hook
export const useAICreateSession = () => {
  const [, fetch] = useRequest<
    { data: { session: { id: string; title: string } } },
    { featureType: string; title?: string }
  >(
    {
      url: NodeIPCServerUrl.AISessionsCreate,
      method: 'post',
    },
    { manual: true },
  );

  const createSession = useCallback(
    async (featureType: string, title?: string) =>
      fetch({ data: { featureType, title } }),
    [fetch],
  );

  return { createSession };
};

// info 重命名会话 Hook
export const useAIRenameSession = () => {
  const [, fetch] = useRequest<
    { data: { success: boolean } },
    { featureType: string; conversationId: string; title: string }
  >(
    {
      url: NodeIPCServerUrl.AISessionsRename,
      method: 'post',
    },
    { manual: true },
  );

  const renameSession = useCallback(
    async (featureType: string, conversationId: string, title: string) =>
      fetch({ data: { featureType, conversationId, title } }),
    [fetch],
  );

  return { renameSession };
};

// info 清除会话 Hook
export const useAIClearSession = () => {
  const [, fetch] = useRequest<
    { data: { success: boolean } },
    { featureType: string; conversationId: string }
  >(
    {
      url: NodeIPCServerUrl.AISessionsClear,
      method: 'post',
    },
    { manual: true },
  );

  const clearSession = useCallback(
    async (featureType: string, conversationId: string) =>
      fetch({ data: { featureType, conversationId } }),
    [fetch],
  );

  return { clearSession };
};

// info 清除所有会话 Hook
export const useAIClearAllSessions = () => {
  const [, fetch] = useRequest<
    { data: { success: boolean } },
    { featureType: string }
  >(
    {
      url: NodeIPCServerUrl.AISessionsClearAll,
      method: 'post',
    },
    { manual: true },
  );

  const clearAllSessions = useCallback(
    async (featureType: string) =>
      fetch({ data: { featureType } }),
    [fetch],
  );

  return { clearAllSessions };
};

// info 获取会话 traceId Hook
export const useGetSessionTraceId = () => {
  const [, fetch] = useRequest<
    { data: { traceId: string | null } },
    { conversationId: string }
  >(
    {
      url: NodeIPCServerUrl.AISessionsGetTraceId,
      method: 'post',
    },
    { manual: true },
  );

  const getSessionTraceId = useCallback(
    async (conversationId: string) =>
      fetch({ data: { conversationId } }),
    [fetch],
  );

  return { getSessionTraceId };
};