// info useExecutionOverlay — 流式覆盖层 hook，基于 ai 包的 readUIMessageStream
// info 每个活跃执行启动独立的 readUIMessageStream 读取器，流结束后触发 onFinish
// info 使用 readUIMessageStream<UIMessage>，边界处通过 as 断言桥接类型差异
// info TODO(F23): 统一为基于 ai UIMessage 的类型体系后移除 as 断言

import { readUIMessageStream } from 'ai';
import type { UIMessage } from 'ai';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SSEChatTransport } from '../transport/SSEChatTransport';
import type { YuanUIMessage } from '../types/message';
import type { YuanMessagePart } from '../types/parts';

// info 活跃执行信息
interface ActiveExecution {
  // info 执行 ID
  executionId: string;
  // info 锚定消息 ID
  anchorMessageId?: string;
  // info 对话 ID
  chatId: string;
}

// info 执行结束事件
export interface ExecutionFinishEvent {
  // info 最终消息快照
  message: YuanUIMessage;
  // info 是否被中止
  isAbort: boolean;
  // info 是否为错误
  isError: boolean;
}

// info 覆盖层 hook 选项
export interface UseExecutionOverlayOptions {
  // info 执行结束回调
  onFinish?: (executionId: string, event: ExecutionFinishEvent) => void;
}

// info 返回类型
export interface ExecutionOverlayApi {
  // info messageId → 流式 parts
  overlay: Record<string, YuanMessagePart[]>;
  // info 最新助手快照列表
  liveAssistants: YuanUIMessage[];
  // info 释放指定消息的 overlay
  disposeOverlay: (messageId: string) => void;
  // info 重置所有 overlay
  reset: () => void;
}

// info 读取器句柄
interface ReaderHandle {
  // info 取消读取
  cancel: () => void;
  // info 注销
  unregister: () => void;
}

/**
 * 共享已稳定的 part 引用 — 保持已完成且内容相同的 part 引用一致，
 * 避免 React 因流式更新产生不必要重渲染。
 * @param oldParts - 上一轮 parts
 * @param newParts - 当前轮 parts
 * @returns 稳定引用后的 parts 数组（新数组实例）
 */
export function shareSettledPartReferences(
  oldParts: YuanMessagePart[],
  newParts: YuanMessagePart[],
): YuanMessagePart[] {
  const oldMap = new Map(oldParts.map((p) => [p.id, p]));
  return newParts.map((newPart) => {
    const oldPart = oldMap.get(newPart.id);
    if (
      oldPart &&
      (newPart as unknown as Record<string, unknown>).state === 'done' &&
      (oldPart as unknown as Record<string, unknown>).state === 'done' &&
      JSON.stringify(oldPart) === JSON.stringify(newPart)
    ) {
      return oldPart;
    }
    return newPart;
  });
}

// info 从 uiMessages 中选取种子消息
function pickSeed(
  uiMessages: YuanUIMessage[],
  anchorMessageId?: string,
): YuanUIMessage | undefined {
  if (!anchorMessageId) return undefined;
  const found = uiMessages.find((m) => m.id === anchorMessageId);
  if (!found) {
    const now = Date.now();
    return {
      id: anchorMessageId,
      role: 'assistant' as const,
      content: '',
      parts: [],
      metadata: {
        status: 'pending' as const,
        createdAt: new Date(now).toISOString(),
      },
      createdAt: now,
      updatedAt: now,
    } as YuanUIMessage;
  }
  // info structuredClone 隔离，防止 readUIMessageStream 的原地修改污染缓存
  return { ...found, parts: structuredClone(found.parts ?? []) };
}

// info 构建空的 YuanUIMessage
function emptyMessage(id: string): YuanUIMessage {
  const now = Date.now();
  return {
    id,
    role: 'assistant',
    content: '',
    parts: [],
    metadata: {
      status: 'pending',
      createdAt: new Date(now).toISOString(),
    },
    createdAt: now,
    updatedAt: now,
  } as YuanUIMessage;
}

/**
 * 流式覆盖层 hook。
 *
 * 基于 ai 包的 readUIMessageStream 实现 per-execution 覆盖层：
 * - 每个 activeExecution 调用 transport.sendMessages() 获取独立流
 * - 通过 readUIMessageStream 将 chunk 流转换为 message snapshot
 * - overlay 数据使用 structuredClone 隔离，不污染 DB 缓存
 * - 流结束后触发 onFinish，由调用方负责持久化
 *
 * 与 cherry-studio 的 useExecutionOverlay 对齐核心模式。
 * YuanUIMessage 在传入 SDK 时通过 as 断言转换。
 */
export function useExecutionOverlay(
  topicId: string,
  activeExecutions: readonly ActiveExecution[],
  uiMessages: YuanUIMessage[],
  transport: SSEChatTransport,
  options: UseExecutionOverlayOptions = {},
): ExecutionOverlayApi {
  // info executionId → 最新消息快照
  const [snapshots, setSnapshots] = useState<Record<string, YuanUIMessage>>({});

  // info ref 稳定性
  const uiMessagesRef = useRef(uiMessages);
  uiMessagesRef.current = uiMessages;
  const onFinishRef = useRef(options.onFinish);
  onFinishRef.current = options.onFinish;
  const transportRef = useRef(transport);
  transportRef.current = transport;
  const readersRef = useRef<Map<string, ReaderHandle>>(new Map());
  // info 上一轮 parts 缓存 — 用于 shareSettledPartReferences 引用稳定化
  const prevPartsRef = useRef<Record<string, YuanMessagePart[]>>({});

  // info 话题切换 → 清理所有读取器并重置状态
  useEffect(() => {
    setSnapshots({});
    prevPartsRef.current = {};
    // info 复制 ref 值到局部变量，避免 cleanup 中 ref 值已变化
    const readers = readersRef.current;
    return () => {
      for (const r of readers.values()) {
        r.cancel();
        r.unregister();
      }
      readers.clear();
    };
  }, [topicId]);

  // info 管理 activeExecutions 的读取器
  useEffect(() => {
    const readers = readersRef.current;
    const live = new Set(activeExecutions.map((e) => e.executionId));

    // info 清理不再活跃的执行
    for (const [executionId, handle] of [...readers]) {
      if (live.has(executionId)) continue;
      handle.cancel();
      handle.unregister();
      readers.delete(executionId);
      // info 清理 prevParts 缓存
      delete prevPartsRef.current[executionId];
    }

    // info 为每个新活跃执行创建读取器
    for (const { executionId, anchorMessageId } of activeExecutions) {
      if (readers.has(executionId)) continue;

      // info 清除该执行的旧快照
      setSnapshots((prev) => {
        if (!(executionId in prev)) return prev;
        const next = { ...prev };
        delete next[executionId];
        return next;
      });

      let cancelled = false;
      let isAbort = false;
      let isError = false;

      readers.set(executionId, {
        cancel: () => {
          cancelled = true;
        },
        unregister: () => {
          // info 清理逻辑（在 finally 中统一处理）
        },
      });

      void (async () => {
        const seed = pickSeed(uiMessagesRef.current, anchorMessageId);
        let last: YuanUIMessage | undefined;

        try {
          // info 通过 transport 获取流
          // info as 断言：YuanUIMessage[] 结构上兼容 UIMessage[]（bridge to ai SDK）
          const stream = await transportRef.current.sendMessages({
            trigger: 'regenerate-message',
            chatId: topicId,
            messageId: anchorMessageId,
            messages: uiMessagesRef.current as unknown as UIMessage[],
            abortSignal: undefined,
          } as Parameters<typeof transportRef.current.sendMessages>[0]);

          // info 使用 readUIMessageStream 处理流
          // info as 断言：YuanUIMessage 结构上兼容 UIMessage（bridge to ai SDK）
          for await (const snapshot of readUIMessageStream<UIMessage>({
            stream,
            message: seed as unknown as UIMessage,
            terminateOnError: false,
            onError: (err) => {
              console.warn('readUIMessageStream error', {
                topicId,
                executionId,
                err,
              });
            },
          })) {
            if (cancelled) break;
            // info as 断言：snapshot 还原为 YuanUIMessage 类型
            last = snapshot as unknown as YuanUIMessage;
            const rawParts = (snapshot as unknown as YuanUIMessage).parts as YuanMessagePart[];
            const prevParts = prevPartsRef.current[executionId] || [];
            // info 对已完成且内容不变的 part 保持引用一致性，减少 React 重渲染
            const stabilizedParts = shareSettledPartReferences(prevParts, rawParts);
            prevPartsRef.current[executionId] = stabilizedParts;
            setSnapshots((prev) => ({
              ...prev,
              [executionId]: { ...(snapshot as unknown as YuanUIMessage), parts: stabilizedParts },
            }));
          }

          isAbort = cancelled;
        } catch (err) {
          isError = true;
          console.warn('execution reader threw', { topicId, executionId, err });
        } finally {
          if (!cancelled) {
            const message = last ?? seed;
            if (message || isError) {
              onFinishRef.current?.(executionId, {
                message: message ?? emptyMessage(''),
                isAbort,
                isError,
              });
            }
          }
        }
      })();
    }

    // info 清理函数
    return () => {
      for (const [executionId, handle] of [...readers]) {
        if (!live.has(executionId)) continue;
        handle.cancel();
        handle.unregister();
        readers.delete(executionId);
      }
    };
  }, [topicId, activeExecutions]);

  // info 最终卸载时清理
  useEffect(() => {
    const readers = readersRef.current;
    return () => {
      for (const r of readers.values()) {
        r.cancel();
        r.unregister();
      }
      readers.clear();
    };
  }, []);

  // info 构建 overlay map
  const overlay = useMemo<Record<string, YuanMessagePart[]>>(() => {
    const out: Record<string, YuanMessagePart[]> = {};
    for (const snapshot of Object.values(snapshots)) {
      if (snapshot?.parts?.length)
        out[snapshot.id] = snapshot.parts as YuanMessagePart[];
    }
    return out;
  }, [snapshots]);

  // info 构建 liveAssistants 列表
  const liveAssistants = useMemo<YuanUIMessage[]>(
    () =>
      Object.values(snapshots).filter(
        (s): s is YuanUIMessage => s?.role === 'assistant',
      ),
    [snapshots],
  );

  // info 释放指定 messageId 的 overlay
  const disposeOverlay = (messageId: string): void => {
    setSnapshots((prev) => {
      const entry = Object.entries(prev).find(([, s]) => s.id === messageId);
      if (!entry) return prev;
      const next = { ...prev };
      delete next[entry[0]];
      return next;
    });
  };

  // info 重置所有 overlay
  const reset = (): void => setSnapshots({});

  return {
    overlay,
    liveAssistants,
    disposeOverlay,
    reset,
  };
}
