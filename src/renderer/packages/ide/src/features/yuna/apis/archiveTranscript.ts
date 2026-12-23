/** 预算化转录查看 RPC（nodeServer POST 通道） */

import { useCallback } from 'react';

import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';
import type {
  ArchiveTranscriptDetailRequest,
  ArchiveTranscriptView,
  SessionPackRpcBody,
  SessionPackRpcResult,
} from '../../../../../agent-chat/src/types/sessionPackRpcTypes';

/** 转录查看入参 */
export interface ArchiveTranscriptInput {
  /** 会话线程 id */
  threadId: string;
  /** 限定工作区键 */
  workspaceKey?: string;
  /** 展示级别 */
  detail?: ArchiveTranscriptDetailRequest;
  /** 字符预算 */
  budget?: number;
  /** 轮次选择（负数倒数） */
  turns?: number | readonly [number, number];
}

/** 转录查看 hook（手动触发，避免打开即请求） */
export function useArchiveTranscript() {
  const [, fetch] = useRequest<SessionPackRpcResult, SessionPackRpcBody>(
    { url: NodeIPCServerUrl.IdeSessionPackRpc, method: 'post' },
    { manual: true },
  );

  /** 执行查看并归一化失败响应 */
  const run = useCallback(
    async (input: ArchiveTranscriptInput): Promise<ArchiveTranscriptView> => {
      const response = await fetch({
        data: {
          action: 'archive-transcript',
          threadId: input.threadId,
          ...(input.workspaceKey ? { workspaceKey: input.workspaceKey } : {}),
          ...(input.detail !== undefined ? { detail: input.detail } : {}),
          ...(input.budget !== undefined ? { budget: input.budget } : {}),
          ...(input.turns !== undefined ? { turns: input.turns } : {}),
        },
      });
      const result = response?.data;
      if (!result?.ok || !result.transcript) {
        throw new Error(result?.error || result?.code || '转录查看失败');
      }
      return result.transcript;
    },
    [fetch],
  );

  return { run };
}
