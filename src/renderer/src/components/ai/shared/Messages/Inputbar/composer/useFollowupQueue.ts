// info 跟进消息队列管理 Hook
// info 管理每个会话的 FIFO 跟进消息队列（localStorage 持久化）
// info 当 AI 流式输出时，用户发送的消息排队而非直接发送；流式完成后自动排空
// info 参考 useFollowupQueue 设计，适配 yuan-platform 存储层

import { useCallback, useEffect, useRef, useState } from 'react';
import { Storage } from '../../../../../../utils/storage';
import type { ComposerSerializedDraft } from './types';

// info 跟进队列项
export interface FollowupQueueItem {
  // info 唯一标识
  id: string;
  // info 序列化草稿（文本 + tokens）
  draft: ComposerSerializedDraft;
  // info 发送就绪的 payload（文本 + parts + files/models）
  payload: ComposerQueuedMessagePayload;
}

// info 发送就绪的消息 payload
export interface ComposerQueuedMessagePayload {
  // info 消息文本
  text: string;
  // info 消息部分（text/file/image 等）
  parts?: unknown[];
  // info 附件文件
  files?: unknown[];
  // info 模型 ID
  modelId?: string;
  // info 附件列表（ChatComposer 使用）
  attachments?: unknown[];
  // info 用户消息部分（ChatComposer 使用）
  userMessageParts?: unknown[];
  // info 提及的模型 ID 列表（ChatComposer 使用）
  mentionedModels?: string[];
  // info 推理强度（ChatComposer 使用）
  reasoningEffort?: string;
  // info 快速模式（ChatComposer 使用）
  fastMode?: boolean;
}

// info 队列 TTL（24 小时）
const QUEUE_TTL = 24 * 60 * 60 * 1000;

// info localStorage 键名前缀
const QUEUE_KEY_PREFIX = 'composer.followup_queue.';
const PAUSED_KEY_PREFIX = 'composer.followup_queue_paused.';

// info 从 Storage 加载队列
function loadQueue(scopeKey: string): FollowupQueueItem[] {
  try {
    const data = Storage.get<{ items: FollowupQueueItem[]; timestamp: number } | null>(
      QUEUE_KEY_PREFIX + scopeKey,
      null,
    );
    if (!data) return [];
    // info 检查 TTL 过期
    if (Date.now() - data.timestamp > QUEUE_TTL) {
      Storage.remove(QUEUE_KEY_PREFIX + scopeKey);
      return [];
    }
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return [];
  }
}

// info 持久化队列到 Storage
function persistQueue(scopeKey: string, items: FollowupQueueItem[]): void {
  try {
    Storage.set(QUEUE_KEY_PREFIX + scopeKey, { items, timestamp: Date.now() });
  } catch {
    // info Storage 写入失败，静默忽略
  }
}

// info 加载暂停状态
function loadPaused(scopeKey: string): boolean {
  try {
    return Storage.get<string>(PAUSED_KEY_PREFIX + scopeKey, 'false') === 'true';
  } catch {
    return false;
  }
}

// info 持久化暂停状态
function persistPaused(scopeKey: string, paused: boolean): void {
  try {
    Storage.set(PAUSED_KEY_PREFIX + scopeKey, String(paused));
  } catch {
    // info Storage 写入失败，静默忽略
  }
}

// info useFollowupQueue 参数
interface UseFollowupQueueParams {
  // info 每个会话的唯一键（如 `${topicId}:${assistantId}`）
  scopeKey: string;
  // info 流式输出是否已完成（done 且未确认）
  isFulfilled: boolean;
  // info 确认完成（使排空只触发一次）
  markSeen: () => void;
  // info 排空时发送 payload，返回是否发送成功
  onDrain: (payload: ComposerQueuedMessagePayload) => Promise<boolean>;
  // info 排空失败回调
  onDrainFailed?: () => void;
}

// info 跟进队列控制器
export interface FollowupQueueController {
  // info 队列项列表
  items: FollowupQueueItem[];
  // info 入队
  enqueue: (draft: ComposerSerializedDraft, payload: ComposerQueuedMessagePayload) => void;
  // info 按 ID 移除
  removeId: (id: string) => void;
  // info 重新排序
  reorder: (nextItems: FollowupQueueItem[]) => void;
  // info 立即发送指定队列项（steer 直发：不等流完成，成功返回 true 并出队）
  steerNow: (id: string) => Promise<boolean>;
  // info 是否暂停排空
  paused: boolean;
  // info 设置暂停状态
  setPaused: (paused: boolean) => void;
}

// info 跟进消息队列 Hook
// info 每个会话独立 FIFO 队列，流式输出时排队，完成后自动排空
export function useFollowupQueue({
  scopeKey,
  isFulfilled,
  markSeen,
  onDrain,
  onDrainFailed,
}: UseFollowupQueueParams): FollowupQueueController {
  const [items, setItems] = useState<FollowupQueueItem[]>(() => loadQueue(scopeKey));
  const [paused, setPausedState] = useState(() => loadPaused(scopeKey));

  // info 最新值引用（避免 effect 依赖变化导致重复执行）
  const scopeKeyRef = useRef(scopeKey);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onDrainRef = useRef(onDrain);
  onDrainRef.current = onDrain;
  const onDrainFailedRef = useRef(onDrainFailed);
  onDrainFailedRef.current = onDrainFailed;

  // info 持久化队列
  const persist = useCallback((next: FollowupQueueItem[]) => {
    persistQueue(scopeKeyRef.current, next);
  }, []);

  // info 切换会话时重新加载队列
  useEffect(() => {
    if (scopeKeyRef.current === scopeKey) return;
    scopeKeyRef.current = scopeKey;
    setItems(loadQueue(scopeKey));
    setPausedState(loadPaused(scopeKey));
  }, [scopeKey]);

  // info 设置暂停状态
  const setPaused = useCallback((nextPaused: boolean) => {
    persistPaused(scopeKeyRef.current, nextPaused);
    setPausedState(nextPaused);
  }, []);

  // info 入队
  const enqueue = useCallback(
    (draft: ComposerSerializedDraft, payload: ComposerQueuedMessagePayload) => {
      setItems((prev) => {
        const next = [...prev, { id: crypto.randomUUID(), draft, payload }];
        persist(next);
        return next;
      });
    },
    [persist],
  );

  // info 按 ID 移除
  const removeId = useCallback(
    (id: string) => {
      setItems((prev) => {
        const next = prev.filter((item) => item.id !== id);
        persist(next);
        return next;
      });
    },
    [persist],
  );

  // info 重新排序
  const reorder = useCallback(
    (nextItems: FollowupQueueItem[]) => {
      setItems(nextItems);
      persist(nextItems);
    },
    [persist],
  );

  // info 立即发送指定队列项（steer 直发，对齐 cherry 手动 steer 路径）
  // info 经 onDrainRef 走 sendMessage 路径；成功出队返回 true，失败触发 onDrainFailed 返回 false
  const steerNow = useCallback(
    async (id: string): Promise<boolean> => {
      const item = itemsRef.current.find((entry) => entry.id === id);
      if (!item) return false;
      const sent = await onDrainRef.current(item.payload);
      if (sent) {
        removeId(id);
        return true;
      }
      onDrainFailedRef.current?.();
      return false;
    },
    [removeId],
  );

  // info 排空：流式完成后，每次发送一个队首消息
  // info 发送成功后出队，下次流式完成继续排空队首
  useEffect(() => {
    if (!isFulfilled || paused) return;
    const head = itemsRef.current[0];
    if (!head) return;
    markSeen();
    const reportDrainFailure = () => onDrainFailedRef.current?.();
    void onDrainRef.current(head.payload).then(
      (sent) => {
        if (sent) removeId(head.id);
        else reportDrainFailure();
      },
      reportDrainFailure,
    );
  }, [isFulfilled, paused, markSeen, removeId]);

  return { items, enqueue, removeId, reorder, steerNow, paused, setPaused };
}