/**
 * useAcpStepCaption — 为当前 ACP 会话最近一步工具写一行摘要并缓存。
 *
 * - 按「会话 id + 工具调用 id」幂等缓存，合成中的步骤不重复请求；
 * - 请求在 effect 内异步发起，不阻塞对话主流；失败静默保底（保持无摘要）；
 * - 只在工具步到终态后触发，避免对进行中的步骤提前摘要。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { getAcpVisibleThreadId, useAcpVisibleDraft } from '../utils/acpStreamStore';
import { buildStepCaptionInput } from '../utils/acpStepCaptionCore';
import { useStepSummaryRequest } from '../apis/stepSummary';

/** 摘要缓存（键 = 会话 id + 工具调用 id） */
const captionCache = new Map<string, string>();
/** 合成中的请求键（防重复请求） */
const inflight = new Set<string>();

/** 读取当前会话最近一步工具的一行摘要；无摘要返回 null */
export function useAcpStepCaption(): string | null {
  const draft = useAcpVisibleDraft();
  const threadId = getAcpVisibleThreadId();
  const input = useMemo(() => buildStepCaptionInput(draft?.blocks ?? []), [draft]);
  const [, request] = useStepSummaryRequest();
  /** 请求器最新引用（避免 effect 依赖频繁变化） */
  const requestRef = useRef(request);
  requestRef.current = request;
  /** 当前展示的摘要 */
  const [caption, setCaption] = useState<string | null>(null);
  /** 缓存键：会话 + 工具调用 id */
  const cacheKey = input ? `${threadId ?? ''}:${input.key}` : null;
  /** 记录当前请求的 digest（避免把 digest 放进 effect 依赖） */
  const digestRef = useRef('');
  digestRef.current = input?.digest ?? '';

  useEffect(() => {
    if (!cacheKey) {
      setCaption(null);
      return;
    }
    const cached = captionCache.get(cacheKey);
    if (cached) {
      setCaption(cached);
      return;
    }
    // 新步骤：先清空，避免显示上一步的摘要
    setCaption(null);
    if (inflight.has(cacheKey)) {
      return;
    }
    inflight.add(cacheKey);
    const key = cacheKey;
    void requestRef
      .current({ data: { digest: digestRef.current } })
      .then((response) => {
        const data = response?.data;
        if (data?.ok && data.caption) {
          captionCache.set(key, data.caption);
          setCaption(data.caption);
        }
      })
      .catch(() => undefined)
      .finally(() => inflight.delete(key));
  }, [cacheKey]);

  return caption;
}
