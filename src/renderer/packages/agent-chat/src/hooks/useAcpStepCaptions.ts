/**
 * useAcpStepCaptions — 为当前 ACP 会话每个已完成工具步写一行摘要并缓存。
 *
 * - 按「会话 id + 工具调用 id」幂等缓存，同一步骤只请求一次；
 * - 请求经串行队列异步发起，不阻塞对话主流；失败静默保底（该步无摘要）；
 * - 仅在开关开启时为缺失步骤请求，关闭时不发请求也不展示。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { getAcpVisibleThreadId, useAcpVisibleDraft } from '../utils/acpStreamStore';
import { buildStepCaptionInputs } from '../utils/acpStepCaptionCore';
import { useStepSummaryRequest } from '../apis/stepSummary';

/** 单条摘要展示行 */
export interface StepSummaryLine {
  /** 步骤键（工具调用 id，供列表 key） */
  key: string;
  /** 一行摘要文本 */
  caption: string;
}

/** 摘要缓存（键 = 会话 id + 工具调用 id） */
const captionCache = new Map<string, string>();
/** 已排队或请求中的键（同步占位，防重复请求） */
const scheduled = new Set<string>();
/** 缓存变更订阅者（多实例共享同一缓存） */
const listeners = new Set<() => void>();

/** 通知所有订阅者缓存已更新 */
function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

/** 串行队列：历史回放时逐条请求，避免并发打满小模型 */
let chain: Promise<void> = Promise.resolve();

/** 单次请求执行器：返回摘要响应（失败或缺内容时由上层静默） */
type CaptionRun = () => Promise<{ ok?: boolean; caption?: string } | undefined>;

/** 将某个步骤入队请求；命中缓存或已在队列中则跳过 */
function enqueue(key: string, run: CaptionRun): void {
  if (captionCache.has(key) || scheduled.has(key)) {
    return;
  }
  scheduled.add(key);
  chain = chain.then(async () => {
    try {
      if (!captionCache.has(key)) {
        const data = await run();
        if (data?.ok && data.caption) {
          captionCache.set(key, data.caption);
          notify();
        }
      }
    } catch {
      // info 失败静默：该步保持无摘要
    } finally {
      scheduled.delete(key);
    }
  });
}

/**
 * 读取当前会话每个已完成工具步的一行摘要。
 * @param enabled 显示开关；关闭时不请求也不返回
 */
export function useAcpStepCaptions(enabled: boolean): StepSummaryLine[] {
  const draft = useAcpVisibleDraft();
  const threadId = getAcpVisibleThreadId();
  const inputs = useMemo(() => buildStepCaptionInputs(draft?.blocks ?? []), [draft]);
  const [, request] = useStepSummaryRequest();
  const requestRef = useRef(request);
  requestRef.current = request;
  /** 缓存快照：缓存更新时整体替换以触发重渲染 */
  const [snapshot, setSnapshot] = useState<Map<string, string>>(() => new Map(captionCache));

  useEffect(() => {
    const listener = () => setSnapshot(new Map(captionCache));
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    for (const input of inputs) {
      enqueue(`${threadId ?? ''}:${input.key}`, () =>
        requestRef.current({ data: { digest: input.digest } }).then((response) => response?.data),
      );
    }
  }, [enabled, inputs, threadId]);

  // info 从快照读取已就绪摘要（步骤数很少，直接遍历）
  if (!enabled) {
    return [];
  }
  const lines: StepSummaryLine[] = [];
  for (const input of inputs) {
    const caption = snapshot.get(`${threadId ?? ''}:${input.key}`);
    if (caption) {
      lines.push({ key: input.key, caption });
    }
  }
  return lines;
}
