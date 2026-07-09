/**
 * 强制响应 Hook
 * 管理被@提及Agent的强制响应调度、超时处理
 * 参照AutoGen的SelectorGroupChat强制响应机制
 */
import { useCallback, useMemo } from 'react';
import { useMentionStore } from '../stores/mentionStore';
import { useMentionForceResponse } from '../../../apis';
import type { ForceResponseRequest } from '../types/mention';

/* 强制响应超时时间(ms) */
const FORCE_RESPONSE_TIMEOUT_MS = 60_000;

/* useForceResponse 返回值 */
interface UseForceResponseReturn {
  /* 触发强制响应 */
  trigger: (roleId: string, agentId: string, message: string, messageId: string, roomId: string) => Promise<void>;
  /* 正在等待响应的角色ID列表 */
  pendingRoles: string[];
  /* 超时的角色ID列表 */
  timedOutRoles: string[];
  /* 重试超时响应 */
  retry: (roleId: string, agentId: string, message: string, messageId: string, roomId: string) => Promise<void>;
}

/**
 * 强制响应Hook
 * @param roomId 房间ID
 */
export function useForceResponse(_roomId: string): UseForceResponseReturn {
  /* Store */
  const pendingForceResponses = useMentionStore((s) => s.pendingForceResponses);
  const addPendingForceResponse = useMentionStore((s) => s.addPendingForceResponse);
  const completeForceResponse = useMentionStore((s) => s.completeForceResponse);
  const timeoutForceResponse = useMentionStore((s) => s.timeoutForceResponse);

  /* API */
  const [, forceResponseFetch] = useMentionForceResponse();

  /* 正在等待响应的角色列表 */
  const pendingRoles = useMemo(
    () => Object.keys(pendingForceResponses),
    [pendingForceResponses],
  );

  /* 超时的角色列表 */
  const timedOutRoles = useMemo(
    () => Object.entries(pendingForceResponses)
      .filter(([, p]) => p.isTimedOut)
      .map(([roleId]) => roleId),
    [pendingForceResponses],
  );

  /* 触发强制响应 */
  const trigger = useCallback(
    async (roleId: string, agentId: string, message: string, messageId: string, currentRoomId: string) => {
      const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const sessionKey = `agent:${agentId}:groupchat:${currentRoomId}`;

      const request: ForceResponseRequest = {
        agentId,
        roleId,
        message: `你被@提及了，必须回复此消息。\n${message}`,
        messageId,
        roomId: currentRoomId,
        sessionKey,
        context: {},
      };

      addPendingForceResponse(roleId, requestId);

      try {
        const result = await forceResponseFetch({ data: request });
        if (result?.data?.success) {
          /* 设置超时检测 */
          setTimeout(() => {
            const pending = useMentionStore.getState().pendingForceResponses[roleId];
            if (pending && !pending.isTimedOut) {
              timeoutForceResponse(roleId);
            }
          }, FORCE_RESPONSE_TIMEOUT_MS);
        } else {
          completeForceResponse(roleId);
        }
      } catch {
        completeForceResponse(roleId);
      }
    },
    [addPendingForceResponse, completeForceResponse, timeoutForceResponse, forceResponseFetch],
  );

  /* 重试超时响应 */
  const retry = useCallback(
    async (roleId: string, agentId: string, message: string, messageId: string, currentRoomId: string) => {
      completeForceResponse(roleId);
      await trigger(roleId, agentId, message, messageId, currentRoomId);
    },
    [completeForceResponse, trigger],
  );

  return {
    trigger,
    pendingRoles,
    timedOutRoles,
    retry,
  };
}
