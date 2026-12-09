/**
 * useChatPanelHistory — 对话面板历史数据编排（记忆读取 / 按轮分组 / 删除清空 / 残留清理）。
 *
 * 复用主进程 petChatMemory RPC；回复由全局对话内核写入记忆，面板监听收尾事件后刷新。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePetChatMemoryRpc } from '../../../../../apis/ai/petDesktop';
import type { PetChatMessage } from '../../WhalePet/hooks/petChatModel';
import { PET_CHAT_REPLY_EVENT, type PetChatReplyDetail } from '../../WhalePet/petMenuModel';
import type {
  ChatPanelConfirmKind,
  ChatPanelHistoryController,
  ChatPanelOrphan,
} from '../types';
import { computeMemoryLineIndex, groupMessagesByRound } from '../utils/chatPanelRounds';

/** 默认展示轮数 / 每次加载更早增量 */
const DEFAULT_VISIBLE_ROUNDS = 10;
const OLDER_STEP = 10;

/** hook 入参 */
export interface UseChatPanelHistoryOptions {
  /** 当前实例 id */
  petId: string;
  /** 存活实例 id（残留清理判断） */
  alivePetIds: string[];
  /** 面板是否打开 */
  open: boolean;
  /** 上下文记忆轮数（画记忆分界线；缺省不画） */
  memoryRounds?: number;
}

/** 对话面板历史数据 */
export const useChatPanelHistory = (
  options: UseChatPanelHistoryOptions,
): ChatPanelHistoryController => {
  const { petId, alivePetIds, open, memoryRounds } = options;
  // info 三个独立 RPC 实例：useRequest 同一实例并发调用会互相取消，
  // info 列表与残留查询必须分开，否则只有后发的残留请求会真正发出，列表读取被判失败
  /** 记忆列表 RPC */
  const [, listFetch] = usePetChatMemoryRpc();
  /** 残留查询 RPC */
  const [, residualFetch] = usePetChatMemoryRpc();
  /** 破坏性操作 RPC（删除/清空/残留清理） */
  const [, mutateFetch] = usePetChatMemoryRpc();
  /** 记忆消息 */
  const [messages, setMessages] = useState<PetChatMessage[]>([]);
  /** 读取中 */
  const [loading, setLoading] = useState(false);
  /** 错误 */
  const [error, setError] = useState('');
  /** 可见轮数 */
  const [visibleCount, setVisibleCount] = useState(DEFAULT_VISIBLE_ROUNDS);
  /** 已勾选 ts */
  const [selected, setSelected] = useState<number[]>([]);
  /** 多选模式 */
  const [selecting, setSelecting] = useState(false);
  /** 待确认操作 */
  const [pending, setPending] = useState<ChatPanelConfirmKind | null>(null);
  /** 残留实例 */
  const [orphans, setOrphans] = useState<ChatPanelOrphan[]>([]);
  /** 读取代数（切换实例/卸载后丢弃旧响应） */
  const seqRef = useRef(0);
  /** 存活实例引用（避免父级数组新引用导致 effect 反复重取） */
  const aliveRef = useRef(alivePetIds);
  aliveRef.current = alivePetIds;
  /** 存活实例键（内容变化才重取） */
  const aliveKey = alivePetIds.join('|');

  /** 拉取当前实例记忆与残留清单 */
  const refresh = useCallback(() => {
    seqRef.current += 1;
    /** 本代标记 */
    const seq = seqRef.current;
    setLoading(true);
    setError('');
    void listFetch({ data: { action: 'memory:list', petId } })
      .then((response) => {
        if (seq !== seqRef.current) {
          return;
        }
        const payload = response?.data;
        if (!payload?.ok) {
          setError(payload?.error ?? '读取对话记录失败');
          return;
        }
        setMessages((payload.messages ?? []) as PetChatMessage[]);
      })
      .catch(() => {
        if (seq === seqRef.current) {
          setError('读取对话记录失败');
        }
      })
      .finally(() => {
        if (seq === seqRef.current) {
          setLoading(false);
        }
      });
    void residualFetch({ data: { action: 'memory:residual', alivePetIds: aliveRef.current } })
      .then((response) => {
        if (seq === seqRef.current && response?.data?.ok) {
          // info 优先用带条数的明细；旧服务端只回 petIds 时回落为 0 条
          const detailed = response.data.orphans;
          setOrphans(
            detailed && detailed.length >= 0
              ? detailed
              : (response.data.petIds ?? []).map((petId) => ({ petId, messages: 0 })),
          );
        }
      })
      .catch(() => undefined);
    // info aliveKey 内容变化才重取，数组新引用不触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listFetch, residualFetch, petId, aliveKey]);

  /** 打开/切换实例时重取并复位分页与勾选 */
  useEffect(() => {
    if (!open) {
      return;
    }
    setVisibleCount(DEFAULT_VISIBLE_ROUNDS);
    setSelected([]);
    setSelecting(false);
    setPending(null);
    refresh();
  }, [open, refresh]);

  /** 监听一轮收尾：成功后刷新历史与残留清单 */
  useEffect(() => {
    if (!open) {
      return;
    }
    const handleReply = (event: Event): void => {
      const detail = (event as CustomEvent<PetChatReplyDetail>).detail;
      if (!detail || detail.petId !== petId || !detail.ok) {
        return;
      }
      refresh();
    };
    window.addEventListener(PET_CHAT_REPLY_EVENT, handleReply);
    return () => window.removeEventListener(PET_CHAT_REPLY_EVENT, handleReply);
  }, [open, petId, refresh]);

  /** 按轮分组 */
  const rounds = useMemo(() => groupMessagesByRound(messages), [messages]);
  /** 展示窗口（尾部 visibleCount 轮） */
  const visibleRounds = useMemo(
    () => (rounds.length > visibleCount ? rounds.slice(-visibleCount) : rounds),
    [rounds, visibleCount],
  );
  /** 是否有更早轮次 */
  const hasOlder = rounds.length > visibleCount;
  /** 记忆分界线（可见窗口内，最近 N 轮之前） */
  const memoryLineIndex = useMemo(
    () => computeMemoryLineIndex(visibleRounds.length, memoryRounds),
    [visibleRounds.length, memoryRounds],
  );

  /** 加载更早 */
  const showOlder = useCallback(() => {
    setVisibleCount((prev) => prev + OLDER_STEP);
  }, []);

  /** 放出全部轮次（记忆线定位用） */
  const showAll = useCallback(() => {
    setVisibleCount(rounds.length);
  }, [rounds.length]);

  /** 切换多选模式（退出清空勾选） */
  const toggleSelecting = useCallback(() => {
    setSelecting((prev) => {
      if (prev) {
        setSelected([]);
      }
      return !prev;
    });
  }, []);

  /** 勾选/取消一轮 */
  const toggleRound = useCallback((ts: number) => {
    setSelected((prev) => (prev.includes(ts) ? prev.filter((item) => item !== ts) : [...prev, ts]));
  }, []);

  /** 请求确认 */
  const ask = useCallback((kind: ChatPanelConfirmKind) => {
    setPending(kind);
  }, []);

  /** 取消确认 */
  const cancelAsk = useCallback(() => {
    setPending(null);
  }, []);

  /** 执行破坏性操作 */
  const confirmAsk = useCallback(() => {
    /** 待执行操作 */
    const kind = pending;
    setPending(null);
    if (!kind) {
      return;
    }
    if (kind === 'delete-selected') {
      if (selected.length === 0) {
        return;
      }
      void mutateFetch({ data: { action: 'memory:deletePairs', petId, tsList: selected } })
        .then(() => {
          setSelected([]);
          setSelecting(false);
          refresh();
        })
        .catch(() => setError('删除失败'));
      return;
    }
    if (kind === 'clear-all') {
      void mutateFetch({ data: { action: 'memory:clear', petId } })
        .then(() => refresh())
        .catch(() => setError('清空失败'));
      return;
    }
    void mutateFetch({ data: { action: 'memory:clearResidual', alivePetIds: aliveRef.current } })
      .then(() => refresh())
      .catch(() => setError('清理失败'));
  }, [pending, selected, mutateFetch, petId, refresh]);

  return {
    rounds,
    visibleRounds,
    hasOlder,
    showOlder,
    showAll,
    loading,
    error,
    refresh,
    selected,
    selecting,
    toggleSelecting,
    toggleRound,
    ask,
    cancelAsk,
    pending,
    confirmAsk,
    orphans,
    memoryLineIndex,
  };
};
