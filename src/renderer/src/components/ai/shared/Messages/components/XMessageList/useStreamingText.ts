// info useStreamingText — 流式文本平滑 hook
// info 监听原始文本变化，通过 useSmoothStream 平滑输出
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSmoothStream } from '../../../../../../hooks/useSmoothStream';

/**
 * 流式文本平滑 hook
 * 监听原始文本变化，通过 useSmoothStream 平滑输出
 * @param rawText 原始文本
 * @param isStreaming 是否流式中
 * @param messageId 消息 ID（用于检测消息切换时重置）
 * @returns 平滑后的文本
 */
export function useStreamingText(
  rawText: string,
  isStreaming: boolean,
  messageId: string | undefined,
): string {
  // info 平滑后的文本状态
  const [smoothedText, setSmoothedText] = useState(rawText);
  // info 上次消息 ID（检测切换）
  const lastMessageIdRef = useRef<string | undefined>(messageId);
  // info 上次原始文本（检测变化）
  const prevRawTextRef = useRef(rawText);

  // info 平滑更新回调
  const handleUpdate = useCallback((text: string) => {
    setSmoothedText(text);
  }, []);

  // info useSmoothStream 实例
  const { update, reset } = useSmoothStream({
    onUpdate: handleUpdate,
    streamDone: !isStreaming,
  });

  // info 消息 ID 变化或文本变化时更新
  useEffect(() => {
    // info 消息 ID 变化时重置
    if (lastMessageIdRef.current !== messageId) {
      reset(rawText);
      lastMessageIdRef.current = messageId;
      prevRawTextRef.current = rawText;
      return;
    }
    // info 文本变化时喂入新内容
    if (rawText !== prevRawTextRef.current) {
      update(rawText, !isStreaming);
      prevRawTextRef.current = rawText;
    }
  }, [messageId, rawText, isStreaming, reset, update]);

  // info 非流式时直接返回原始文本
  if (!isStreaming || !messageId) return rawText;

  return smoothedText;
}

