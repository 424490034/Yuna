// useSmoothStream — 自适应抖动缓冲 hook，将突发式 IPC 合并输入排队后以"近期持续到达速率"平滑释放
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GAP_SAMPLES,
  STALL_ARM_ABS_MIN_SEC,
  STALL_ARM_FACTOR,
  TARGET_DELAY_CAP_SEC,
  segmenter,
  type UseSmoothStreamOptions,
} from './smoothStreamPlayout';
import { useSmoothStreamLoop } from './useSmoothStreamLoop';

/**
 * 流式平滑输出 hook
 * @param options 配置项
 * @returns addChunk（增量入队）、update（累积文本入队）、reset（重置）
 */
export const useSmoothStream = ({
  onUpdate,
  streamDone: externalStreamDone,
  minDelay = 10,
  initialText = '',
}: UseSmoothStreamOptions) => {
  /** 待播放的字形队列 */
  const chunkQueueRef = useRef<string[]>([]);
  /** rAF 句柄 */
  const animationFrameRef = useRef<number | null>(null);
  /** 已展示的完整文本 */
  const displayedTextRef = useRef<string>(initialText);
  /** 上一帧时间戳 */
  const lastFrameTimeRef = useRef<number>(0);
  /** 上次 update 调用时的累积文本 — 用于计算增量 */
  const lastAccumulatedRef = useRef<string>(initialText);

  /** 持续速率累加器：自首个 chunk 以来的字形数和首 chunk 时间戳（-1 = 尚无） */
  const totalCharsRef = useRef<number>(0);
  const firstChunkTRef = useRef<number>(-1);

  /** 观察到的停顿时长（秒）的衰减峰值 → 自适应缓冲垫 */
  const stallEstRef = useRef<number>(0);

  /** 近期到达间隙（毫秒）的环形缓冲 — 用于相对 ARM 阈值 */
  const gapsRef = useRef<number[]>([]);

  /** 最近一次到达时间戳 — 跨 arrivalsRef 修剪后仍可测量 >窗口停顿的间隙 */
  const lastArrivalTRef = useRef<number>(0);

  /** 首个 chunk 到达前为 false：启动/TTFT 间隙武装缓冲垫但不进入节奏中位数样本 */
  const sawFirstChunkRef = useRef<boolean>(false);

  /** 帧间低于 1 字形/帧的播放预算累积 — 使慢速流不必被迫提升到 MIN_STEP/帧 */
  const creditRef = useRef<number>(0);

  /** 内部流完成状态（当未传入 externalStreamDone 时使用） */
  const [internalStreamDone, setInternalStreamDone] = useState<boolean>(false);
  const streamDone = externalStreamDone ?? internalStreamDone;

  /** onUpdate 回调的 ref — 避免回调变更触发重新渲染 */
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  });

  /** ensureLoop 的 ref — 供 addChunk 内部调用而不触发重新渲染 */
  const ensureLoopRef = useRef<() => void>(() => {});

  /** 启动按到达速率播放的渲染循环 */
  useSmoothStreamLoop({
    refs: {
      chunkQueueRef,
      animationFrameRef,
      displayedTextRef,
      lastFrameTimeRef,
      totalCharsRef,
      firstChunkTRef,
      stallEstRef,
      creditRef,
      lastArrivalTRef,
      onUpdateRef,
      ensureLoopRef,
    },
    streamDone,
    minDelay,
  });

  /** 将增量 chunk 切分为字形并入队 */
  const addChunk = useCallback((chunk: string) => {
    const chars = Array.from(segmenter.segment(chunk)).map((s) => s.segment);
    if (chars.length === 0) return;
    const now = performance.now();
    chunkQueueRef.current = [...chunkQueueRef.current, ...chars];
    if (firstChunkTRef.current < 0) firstChunkTRef.current = now;
    totalCharsRef.current += chars.length;

    // 停顿检测：间隙仅当远超此流自身近期节奏（相对 ARM）时才算"停顿" — 保护慢但稳定的提供者
    const prev = lastArrivalTRef.current;
    lastArrivalTRef.current = now;
    if (prev > 0) {
      const gap = now - prev;
      const gaps = gapsRef.current;
      // 启动/TTFT 间隙武装缓冲垫但排除在节奏中位数之外（中位数在 GAP_SAMPLES 上
      // 已对约百分之几的周期性停顿鲁棒，但近空环中单个巨大 TTFT 会毒化它）
      if (sawFirstChunkRef.current) {
        gaps.push(gap);
        if (gaps.length > GAP_SAMPLES) gaps.shift();
      }
      const sorted = [...gaps].sort((a, b) => a - b);
      const medGap = sorted[sorted.length >> 1] ?? 0;
      const armMs = Math.max(STALL_ARM_ABS_MIN_SEC * 1000, STALL_ARM_FACTOR * medGap);
      if (gap > armMs) {
        // 快攻击：一次停顿立即武装缓冲垫（钳制到 CAP）
        stallEstRef.current = Math.max(stallEstRef.current, Math.min(gap / 1000, TARGET_DELAY_CAP_SEC));
      }
      sawFirstChunkRef.current = true;
    }
    ensureLoopRef.current();
  }, []);

  /** 重置队列和所有状态，可选设置新文本 */
  const reset = useCallback(
    (newText = '') => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      chunkQueueRef.current = [];
      totalCharsRef.current = 0;
      firstChunkTRef.current = -1;
      stallEstRef.current = 0;
      gapsRef.current = [];
      lastArrivalTRef.current = 0;
      sawFirstChunkRef.current = false;
      creditRef.current = 0;
      lastFrameTimeRef.current = 0;
      displayedTextRef.current = newText;
      lastAccumulatedRef.current = newText;
      if (externalStreamDone === undefined) setInternalStreamDone(false);
      onUpdateRef.current(newText);
      // 复活循环：刚被取消，且同值 setInternalStreamDone 不会改变 renderLoop 身份
      ensureLoopRef.current();
    },
    [externalStreamDone]
  );

  /**
   * 累积文本式入口。匹配 (text, isComplete) 签名：计算与上次调用的增量，
   * 在 isComplete=true 时切换 streamDone。仅在未传入外部 streamDone 时可用。
   */
  const update = useCallback(
    (accumulated: string, isComplete: boolean) => {
      if (accumulated.startsWith(lastAccumulatedRef.current)) {
        const delta = accumulated.slice(lastAccumulatedRef.current.length);
        lastAccumulatedRef.current = accumulated;
        if (delta) addChunk(delta);
      } else {
        // 非单调更新（如调用方在完成时修剪）：前缀扩展假设破裂。
        // 重新基准化使最终展示文本精确等于 accumulated（UI ⇄ 已解析/保存一致）
        lastAccumulatedRef.current = accumulated;
        const shown = displayedTextRef.current;
        if (accumulated.startsWith(shown)) {
          chunkQueueRef.current = Array.from(segmenter.segment(accumulated.slice(shown.length))).map((s) => s.segment);
        } else {
          chunkQueueRef.current = [];
          displayedTextRef.current = accumulated;
          onUpdateRef.current(accumulated);
        }
        ensureLoopRef.current();
      }
      if (isComplete && externalStreamDone === undefined) setInternalStreamDone(true);
    },
    [addChunk, externalStreamDone]
  );

  return { addChunk, reset, update };
};
