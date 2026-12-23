/**
 * 移除语音讨论：调用 session remove 指令，删除服务端会话与检查点文件。
 * 返回 true 表示移除成功；失败返回 false，由调用方保留卡片并提示重试。
 */

import { useCallback, useRef } from 'react';
import { useRequest } from '../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../vendor/renderer/packages/ide/src/consts/request';
import type {
  DiscussionSessionBody,
  DiscussionSessionBodyResponse,
} from '../types/discussionClient';

/** 移除讨论请求函数 */
export type DiscussionRemoveFn = (sessionId: string) => Promise<boolean>;

/** 移除语音讨论 hook */
export function useDiscussionRemove(): DiscussionRemoveFn {
  const [, runSession] = useRequest<DiscussionSessionBodyResponse, DiscussionSessionBody>(
    { url: NodeIPCServerUrl.AiDiscussionSession, method: 'post' },
    { manual: true },
  );
  /** 最新请求函数镜像（避免闭包过期） */
  const runRef = useRef(runSession);
  runRef.current = runSession;

  return useCallback(async (sessionId: string): Promise<boolean> => {
    if (!sessionId) {
      return false;
    }
    try {
      await runRef.current({ data: { action: 'remove', sessionId } });
      return true;
    } catch {
      return false;
    }
  }, []);
}
