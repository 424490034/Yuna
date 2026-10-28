// useSmoothStreamLoop — 按到达速率与自适应缓冲垫播放队列的 rAF 渲染循环
import { useCallback, useEffect } from 'react';
import {
  MAX_BACKLOG,
  MAX_FRAME_DT_MS,
  MIN_STEP,
  POST_STREAM_DRAIN_SEC,
  POST_STREAM_STEP,
  RELAX_SEC,
  STALL_RELEASE_SEC,
  SUSTAINED_MIN_MS,
  TARGET_DELAY_CAP_SEC,
  TARGET_DELAY_FLOOR_SEC,
  type SmoothStreamLoopRefs,
} from './smoothStreamPlayout';

/** 渲染循环 hook 参数 */
interface UseSmoothStreamLoopOptions {
  /** 循环所需的引用集合 */
  refs: SmoothStreamLoopRefs;
  /** 流是否已完成 */
  streamDone: boolean;
  /** 最小帧间隔（毫秒） */
  minDelay: number;
}

/** 启动并维护 rAF 渲染循环 */
export function useSmoothStreamLoop({
  refs,
  streamDone,
  minDelay,
}: UseSmoothStreamLoopOptions): void {
  // 解构引用，保持回调依赖稳定
  const {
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
  } = refs;

  /** rAF 渲染循环 — 按速率匹配 + 缓冲垫恢复力播放队列 */
  const renderLoop = useCallback(() => {
    // 待播放队列快照
    const queue = chunkQueueRef.current;

    // 空队列：流已结束则终稿+停止，否则空转一帧
    if (queue.length === 0) {
      if (streamDone) {
        onUpdateRef.current(displayedTextRef.current);
        animationFrameRef.current = null;
        return;
      }
      // 首 token 前空闲时标记流起始时间，使首到达间隙 = 启动/TTFT 延迟并武装缓冲垫
      if (lastArrivalTRef.current === 0) lastArrivalTRef.current = performance.now();
      animationFrameRef.current = requestAnimationFrame(renderLoop);
      return;
    }

    const now = performance.now();
    const last = lastFrameTimeRef.current;

    // 挂载/重置后首帧：无参考 dt 且无速率样本。建立时钟并仅展示 MIN_STEP，
    // 防止循环开始前堆积的突发在一帧内倾倒
    if (last === 0) {
      lastFrameTimeRef.current = now;
      const n = Math.min(MIN_STEP, queue.length);
      displayedTextRef.current += queue.slice(0, n).join('');
      chunkQueueRef.current = queue.slice(n);
      onUpdateRef.current(displayedTextRef.current);
      if (chunkQueueRef.current.length > 0 || !streamDone) {
        animationFrameRef.current = requestAnimationFrame(renderLoop);
      } else {
        animationFrameRef.current = null;
      }
      return;
    }

    // 在未钳制的 elapsed 上节流，使 minDelay > MAX_FRAME_DT_MS 仍可工作；
    // 仅钳制驱动播放数学的 dt（防止后台化恢复的标签页倾倒队列）
    const elapsed = now - last;
    if (elapsed < minDelay) {
      animationFrameRef.current = requestAnimationFrame(renderLoop);
      return;
    }
    lastFrameTimeRef.current = now;
    const dt = Math.min(elapsed, MAX_FRAME_DT_MS);

    let count: number;
    if (streamDone) {
      // 无新到达：短尾部温和打字机，但足够快使大尾部在 POST_STREAM_DRAIN_SEC 内完成
      const perFrameToFinish = Math.ceil((queue.length * dt) / (POST_STREAM_DRAIN_SEC * 1000));
      count = Math.max(POST_STREAM_STEP, perFrameToFinish);
    } else {
      // 持续速率：total / max(elapsed, floor)。停顿中途永不为 0
      const elapsedMs = now - firstChunkTRef.current;
      const ratePerSec = (totalCharsRef.current / Math.max(elapsedMs, SUSTAINED_MIN_MS)) * 1000;

      // 慢释放：已武装缓冲垫向 0 衰减（→ FLOOR），停止停顿的流回到低延迟
      stallEstRef.current *= Math.exp(-(dt / 1000) / STALL_RELEASE_SEC);
      const targetSec = Math.min(TARGET_DELAY_CAP_SEC, Math.max(TARGET_DELAY_FLOOR_SEC, stallEstRef.current));

      // 以到达速率播放，拉向自适应缓冲垫：低于目标 → 减速（让下次突发回填），高于 → 加速
      const target = ratePerSec * targetSec;
      const adjustedRate = ratePerSec + (queue.length - target) / RELAX_SEC;

      if (adjustedRate > 0) {
        // 分数积分：低于 1 字形/帧的预算累积，使真正慢速流以真实速率播放
        creditRef.current += (adjustedRate * dt) / 1000;
        count = Math.floor(creditRef.current);
        creditRef.current -= count;
      } else {
        // adjustedRate ≤ 0 仅当队列深低于缓冲垫 — 停顿耗尽越过平衡点。
        // 以 MIN_STEP 滴出使缓冲持续流动而非冻结。慢但稳定的流保持 adjustedRate > 0 不到达此处
        count = MIN_STEP;
        creditRef.current = 0;
      }
      if (queue.length - count > MAX_BACKLOG) {
        // 相对于实时模型的硬延迟上限
        count = queue.length - MAX_BACKLOG;
      }
    }

    count = Math.min(count, queue.length);

    displayedTextRef.current += queue.slice(0, count).join('');
    chunkQueueRef.current = queue.slice(count);

    onUpdateRef.current(displayedTextRef.current);

    if (chunkQueueRef.current.length > 0 || !streamDone) {
      animationFrameRef.current = requestAnimationFrame(renderLoop);
    } else {
      animationFrameRef.current = null;
    }
  }, [
    animationFrameRef,
    chunkQueueRef,
    creditRef,
    displayedTextRef,
    firstChunkTRef,
    lastArrivalTRef,
    lastFrameTimeRef,
    minDelay,
    onUpdateRef,
    stallEstRef,
    streamDone,
    totalCharsRef,
  ]);

  /**
   * 确保循环存活 — 循环在无事可做时自行停止（animationFrameRef → null）。
   * ensureLoop 复活它；addChunk/reset 调用它，使排队 chunk 或重置后重启不会被搁置
   */
  const ensureLoop = useCallback(() => {
    if (animationFrameRef.current === null) {
      animationFrameRef.current = requestAnimationFrame(renderLoop);
    }
  }, [animationFrameRef, renderLoop]);

  /** 将 ensureLoop 同步给入队/重置逻辑使用 */
  useEffect(() => {
    ensureLoopRef.current = ensureLoop;
  });

  /** 挂载时启动循环，卸载时取消 */
  useEffect(() => {
    ensureLoop();
    return () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [animationFrameRef, ensureLoop]);
}
