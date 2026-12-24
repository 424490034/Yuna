/** 归档会话检索 RPC（nodeServer POST 通道）：标题 + 转录索引检索 */

import { useCallback } from 'react';

import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';
import type {
  ArchiveSearchHit,
  SessionPackRpcBody,
  SessionPackRpcResult,
} from '../../../../../agent-chat/src/types/sessionPackRpcTypes';

/** 归档检索入参 */
export interface ArchiveSearchInput {
  /** 检索词 */
  query: string;
  /** 限定工作区键 */
  workspaceKey?: string;
  /** 返回会话数上限 */
  limit?: number;
  /** 每会话消息命中数上限 */
  perSessionMessages?: number;
}

/** 归档检索结果 */
export interface ArchiveSearchOutput {
  /** 命中会话 */
  records: ArchiveSearchHit[];
  /** 可读文本渲染 */
  text: string;
  /** 索引是否已追平磁盘 */
  caughtUp: boolean;
}

/** 归档检索 hook（手动触发，避免打开即请求） */
export function useArchiveSearch() {
  const [, fetch] = useRequest<SessionPackRpcResult, SessionPackRpcBody>(
    { url: NodeIPCServerUrl.IdeSessionPackRpc, method: 'post' },
    { manual: true },
  );

  /** 执行检索并归一化失败响应 */
  const run = useCallback(
    async (input: ArchiveSearchInput): Promise<ArchiveSearchOutput> => {
      const response = await fetch({
        data: {
          action: 'archive-search',
          query: input.query,
          ...(input.workspaceKey ? { workspaceKey: input.workspaceKey } : {}),
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
          ...(input.perSessionMessages !== undefined
            ? { perSessionMessages: input.perSessionMessages }
            : {}),
        },
      });
      const result = response?.data;
      if (!result?.ok) {
        throw new Error(result?.error || result?.code || '归档检索失败');
      }
      return {
        records: result.records ?? [],
        text: result.text ?? '',
        caughtUp: result.caughtUp ?? true,
      };
    },
    [fetch],
  );

  return { run };
}

export type { ArchiveSearchHit } from '../../../../../agent-chat/src/types/sessionPackRpcTypes';
