/**
 * useChatMemoryWindow — 对话窗记忆读写（列表刷新 / 轮次成对删除 / 清空 / 残留清理）。
 *
 * 一轮对话由既有事件监听方统一执行（气泡/动作/念出），本 hook 只负责历史与清理，
 * 不直接调用对话内核，避免同一句被发送两次。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePetChatMemoryRpc } from '../../../../../apis/ai/petDesktop';
import type { PetChatMessage } from '../../WhalePet/hooks/petChatModel';
import { PET_CHAT_REPLY_EVENT, type PetChatReplyDetail } from '../../WhalePet/petMenuModel';

/** hook 入参 */
export interface ChatMemoryWindowOptions {
  /** 实例 id（记忆归属） */
  petId: string;
  /** 存活实例清单（残留判定；空时仅保留当前实例） */
  alivePetIds: string[];
  /** 本窗是否打开（关闭后不再拉取） */
  active: boolean;
}

/** hook 返回值 */
export interface ChatMemoryWindowController {
  /** 历史消息（按追加顺序） */
  history: PetChatMessage[];
  /** 列表加载中 */
  loading: boolean;
  /** 最近一次错误（空串=无） */
  error: string;
  /** 已删宠物残留实例 id */
  residualIds: string[];
  /** 刷新历史与残留清单 */
  refresh: () => void;
  /** 成对删除一轮 */
  deleteRound: (ts: number) => Promise<void>;
  /** 清空当前实例记忆 */
  clearAll: () => Promise<void>;
  /** 清理已删宠物残留记忆 */
  clearResidual: () => Promise<void>;
}

/** 对话窗记忆控制器 */
export const useChatMemoryWindow = (
  options: ChatMemoryWindowOptions,
): ChatMemoryWindowController => {
  const { petId, alivePetIds, active } = options;
  /** 记忆 RPC（手动触发） */
  const [, memoryFetch] = usePetChatMemoryRpc();
  /** 历史消息 */
  const [history, setHistory] = useState<PetChatMessage[]>([]);
  /** 列表加载中 */
  const [loading, setLoading] = useState(false);
  /** 最近一次错误 */
  const [error, setError] = useState('');
  /** 已删宠物残留实例 id */
  const [residualIds, setResidualIds] = useState<string[]>([]);
  /** 请求序号（切换实例时旧响应晚到不再回写，仅最新序号可 setState） */
  const seqRef = useRef(0);

  /** 拉取历史与残留清单（失败只提示不抛；同 hook 串行请求，并发会互相取消） */
  const refresh = useCallback(() => {
    if (!active) {
      return;
    }
    // info 序号递增后快照本轮序号：晚到的旧响应比对失败即丢弃
    seqRef.current += 1;
    const seq = seqRef.current;
    setLoading(true);
    memoryFetch({ data: { action: 'memory:list', petId } })
      .then((listResponse) => {
        /** 残留清单（串行派发，避免同 hook 并发请求互相取消） */
        return memoryFetch({ data: { action: 'memory:residual', alivePetIds } }).then(
          (residualResponse) => ({ listResponse, residualResponse }),
        );
      })
      .then(({ listResponse, residualResponse }) => {
        if (seq !== seqRef.current) {
          return;
        }
        const list = listResponse?.data;
        if (list?.ok) {
          setHistory(list.messages ?? []);
          setError('');
        } else {
          setError(list?.error ?? '记忆加载失败');
        }
        /** 残留清单 */
        const residual = residualResponse?.data;
        setResidualIds(residual?.ok ? residual.petIds ?? [] : []);
      })
      .catch((err) => {
        if (seq !== seqRef.current) {
          return;
        }
        setError(err instanceof Error ? err.message : '记忆加载失败');
      })
      .finally(() => {
        if (seq === seqRef.current) {
          setLoading(false);
        }
      });
  }, [active, memoryFetch, petId, alivePetIds]);

  /** 打开或切换实例时拉取一次 */
  useEffect(() => {
    refresh();
  }, [refresh]);

  /** 一轮收尾后刷新列表（仅本实例；由对话入口统一派发） */
  useEffect(() => {
    if (!active) {
      return;
    }
    const handleReply = (event: Event): void => {
      /** 收尾负载 */
      const detail = (event as CustomEvent<PetChatReplyDetail>).detail;
      if (detail?.petId && detail.petId !== petId) {
        return;
      }
      refresh();
    };
    window.addEventListener(PET_CHAT_REPLY_EVENT, handleReply);
    return () => {
      window.removeEventListener(PET_CHAT_REPLY_EVENT, handleReply);
    };
  }, [active, petId, refresh]);

  /** 成对删除一轮（user+assistant 同 ts） */
  const deleteRound = useCallback(
    async (ts: number): Promise<void> => {
      try {
        const response = await memoryFetch({ data: { action: 'memory:deletePairs', petId, tsList: [ts] } });
        if (!response?.data?.ok) {
          setError(response?.data?.error ?? '删除失败');
          return;
        }
        setHistory((prev) => prev.filter((item) => item.ts !== ts));
      } catch (err) {
        setError(err instanceof Error ? err.message : '删除失败');
      }
    },
    [memoryFetch, petId],
  );

  /** 清空当前实例记忆 */
  const clearAll = useCallback(async (): Promise<void> => {
    try {
      const response = await memoryFetch({ data: { action: 'memory:clear', petId } });
      if (!response?.data?.ok) {
        setError(response?.data?.error ?? '清空失败');
        return;
      }
      setHistory([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '清空失败');
    }
  }, [memoryFetch, petId]);

  /** 清理已删宠物残留记忆 */
  const clearResidual = useCallback(async (): Promise<void> => {
    try {
      const response = await memoryFetch({
        data: { action: 'memory:clearResidual', alivePetIds },
      });
      if (!response?.data?.ok) {
        setError(response?.data?.error ?? '清理残留失败');
        return;
      }
      setResidualIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '清理残留失败');
    }
  }, [memoryFetch, alivePetIds]);

  return useMemo(
    () => ({ history, loading, error, residualIds, refresh, deleteRound, clearAll, clearResidual }),
    [history, loading, error, residualIds, refresh, deleteRound, clearAll, clearResidual],
  );
};
