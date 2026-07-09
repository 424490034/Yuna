// info Trace 轮询 Hook — 封装 300ms 轮询逻辑
// info 从 TracePage.tsx 拆分（S3 修复：降低主组件文件行数）
// info 行为：
// info   - 间隔 300ms 拉取 spans
// info   - 连续 20 次 allEnded 后停止
// info   - 失败 3 次后停止并显示错误
// info   - 空 span 30 次 + lastSpanCount=0 时停止
// info   - 使用 fetchRef 模式规避 useEffect 死循环
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGetTraceData } from '../../../../../apis/systemGlobal/trace';
import {
  getRootSpans,
  mergeTraceNodes,
  updatePercentAndStart,
} from '../utils/traceTreeBuilder';
import type { TraceNode } from '../types/traceNode';

export interface UseTracePollingParams {
  // info 会话 ID
  topicId: string;
  // info 链路 ID
  traceId: string;
  /**
   * 不透明重启 token — 每次值变化时，销毁当前轮询循环并启动新的
   * 调用方必须传一个会变化的东西（如 turn counter 或 last-message id），
   * 否则轮询停止后无法重启
   */
  reload?: string | number | boolean;
}

export interface UseTracePollingResult {
  // info 当前 spans 树形结构（已合并历史 + 实时）
  spans: TraceNode[];
  // info 手动设置 spans（供外部清空等场景使用）
  setSpans: React.Dispatch<React.SetStateAction<TraceNode[]>>;
  // info 轮询错误信息（失败 3 次后填充）
  pollError: string | null;
}

/**
 * Trace 轮询 Hook — 管理 spans 状态 + 300ms 轮询 + 停止条件
 */
export function useTracePolling({
  topicId,
  traceId,
  reload = false,
}: UseTracePollingParams): UseTracePollingResult {
  const [spans, setSpans] = useState<TraceNode[]>([]);
  const [pollError, setPollError] = useState<string | null>(null);
  const failureCountRef = useRef(0);
  const emptyCountRef = useRef(0);

  // info useGetTraceData hook — manual 触发，每次轮询手动调用
  const [, fetchTraceData] = useGetTraceData();
  // info 用 ref 保存最新 fetch 引用，避免 useEffect 依赖 fetch 导致重新订阅
  const fetchRef = useRef(fetchTraceData);
  fetchRef.current = fetchTraceData;

  // info 合并新旧 span 节点（按 id 索引，递归合并 children）
  const mergeNodes = useCallback(mergeTraceNodes, []);

  // info 轮询主循环 — 间隔 300ms 拉取 spans；连续 20 次 ended 后停止
  useEffect(() => {
    // info interval 必须局部于本次 effect 运行，避免跨 run 泄漏
    let cancelled = false;
    let finished = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    failureCountRef.current = 0;
    emptyCountRef.current = 0;
    setPollError(null);

    const stop = () => {
      finished = true;
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    let lastSpanCount = 0;
    let consecutiveEnded = 0;
    const poll = async () => {
      try {
        const result =
          topicId && traceId
            ? await fetchRef.current({ data: { topicId, traceId } })
            : null;
        if (cancelled) return;
        const newSpans = result?.data ?? [];
        failureCountRef.current = 0;
        const matchedSpans = getRootSpans(newSpans);

        if (matchedSpans.length === 0) {
          emptyCountRef.current++;
          if (emptyCountRef.current >= 30 && lastSpanCount === 0) {
            stop();
            return;
          }
        } else {
          emptyCountRef.current = 0;
          lastSpanCount = matchedSpans.length;
          updatePercentAndStart(matchedSpans);
          setSpans((prev) => mergeNodes(prev, matchedSpans));
        }

        const allEnded =
          matchedSpans.length > 0 &&
          matchedSpans.every((e) => e.endTime && e.endTime > 0);
        consecutiveEnded = allEnded ? consecutiveEnded + 1 : 0;
        if (consecutiveEnded >= 20) stop();
      } catch (error) {
        if (cancelled) return;
        failureCountRef.current++;
        if (failureCountRef.current >= 3) {
          stop();
          setPollError(error instanceof Error ? error.message : String(error));
        }
      }
    };

    const start = async () => {
      await poll();
      // info await 期间 cleanup 触发时跳过 setInterval 注册
      if (cancelled || finished) return;
      intervalId = setInterval(poll, 300);
    };
    void start();

    return () => {
      cancelled = true;
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };
  }, [topicId, traceId, reload, mergeNodes]);

  return { spans, setSpans, pollError };
}
