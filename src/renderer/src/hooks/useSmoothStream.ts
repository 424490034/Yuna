// useSmoothStream — 自适应抖动缓冲 hook，将突发式 IPC 合并输入排队后以"近期持续到达速率"平滑释放
import { useCallback, useEffect, useRef, useState } from 'react';

/** hook 配置项 */
interface UseSmoothStreamOptions {
  /** 每次文本更新回调 */
  onUpdate: (text: string) => void;
  /** 外部流完成控制；省略则由 hook 通过 update(_, isComplete) 内部管理 */
  streamDone?: boolean;
  /** 最小帧间隔（毫秒），用于节流 */
  minDelay?: number;
  /** 初始文本 */
  initialText?: string;
}

/** 支持的语言列表，用于 Intl.Segmenter 分词 */
const languages = ['en-US', 'de-DE', 'es-ES', 'zh-CN', 'zh-TW', 'ja-JP', 'ru-RU', 'el-GR', 'fr-FR', 'pt-PT', 'ro-RO'];

/** 全局分词器实例 — 按字形（grapheme）切分文本 */
const segmenter = new Intl.Segmenter(languages);

/**
 * Playout 是一个自适应抖动缓冲器：突发的、IPC 合并的输入被排队，
 * 然后以"近期持续到达速率"释放，使输出速度跟踪模型 — 模型快则快、慢则慢，
 * 永不超过到达速率（否则会耗尽缓冲并重新引入等待），也不使用旧的固定比例爬行。
 *
 * 速率估计 = 自首个 chunk 以来的总字节数 / max(已用时间, SUSTAINED_MIN_MS)。
 * 分母下限钳制冷启动尖峰（一次突发不会除以约 0）。关键是 elapsed 单调递增
 * 且 total > 0，所以速率在停顿期间不会塌缩为 0 — 这正是让缓冲垫能真正
 * 跨越多秒停顿的关键。（滑动窗口方案 — 早期设计 — 一旦清空就失效了，
 * target = rate * sec 归零，恢复项在约 RELAX 内耗尽整个缓冲垫，无论 CAP 多大。）
 *
 * 仅靠速率匹配没有恢复力：输出 ≈ 平均输入会让缓冲停留在任意位置，
 * 所以突发但快速的流（密集 token 后有块间间隙）会在间隙期间耗尽至空并卡顿。
 * 因此 playout 还通过比例恢复项将队列拉向基于抖动的小缓冲垫：
 * target = rate * TARGET_DELAY_SEC，低于目标 ⇒ 慢于 rate 让下次突发回填，
 * 高于目标 ⇒ 略快。稳态队列收敛到 target，即固定的约 TARGET_DELAY_SEC 显示延迟。
 *
 *  - MIN_STEP 仅是进度保证（防四舍五入停顿），不是速度下限 —
 *    高下限会过度耗尽真正慢速的流。
 *  - MAX_BACKLOG 是相对于实时模型的硬延迟上限。
 *  - 首帧仅展示 MIN_STEP（无真实 dt / 速率），防止挂载前积累的突发在一帧内倾倒。
 *
 * 字符永不被丢弃；"溢出"加速输出而非截断。真正的上游静默且队列空时仍需等待 —
 * 没有算法能展示尚未到达的 token。
 */

/** 持续速率估计的分母下限 — 钳制冷启动尖峰（首突发 ÷ 约 0） */
const SUSTAINED_MIN_MS = 1000;

/**
 * 缓冲垫深度（约等于显示延迟，秒）按流自适应：观察到的停顿时长的衰减峰值，
 * 钳制在 [FLOOR, CAP] 区间。
 *  - FLOOR：任何提供者的最小缓冲垫 — 低于感知阈值的帧量化/抖动底；平滑提供者保持在此。
 *  - CAP：UX 策略预算 — 为平滑性交易的最大稳态延迟（非通用常量，按产品调优）。
 *  - 间隙仅在超过 max(ARM_ABS_MIN, ARM_FACTOR × 近期中位间隙) 时算作"停顿"并武装缓冲垫 —
 *    相对于流自身的节奏，避免误判真正慢但稳定的提供者为停顿。
 *  - 快攻击（一次停顿立即武装），慢释放（在 RELEASE 内衰减，使缓冲垫仍为下次周期性停顿就绪）。
 */
const TARGET_DELAY_FLOOR_SEC = 0.08;
const TARGET_DELAY_CAP_SEC = 0.8;
const STALL_ARM_ABS_MIN_SEC = 0.25;
const STALL_ARM_FACTOR = 6;
const STALL_RELEASE_SEC = 6;
const GAP_SAMPLES = 32;

/** 队列向 target 比例拉近的时间常数 — 远大于帧 dt，确保控制器阻尼良好（无振荡） */
const RELAX_SEC = 0.3;

/** 硬延迟上限 — 相对于实时模型的最大积压量 */
const MAX_BACKLOG = 400;

/** rAF 在后台标签页不触发；恢复时 dt 会巨大并耗尽整个队列。钳制以使隐藏→可见标签页平滑恢复 */
const MAX_FRAME_DT_MS = 100;

/**
 * 上游流结束后不再有新到达，rate_est 衰减至约 0。
 * 尾部以 max(POST_STREAM_STEP 每帧, 足够在 POST_STREAM_DRAIN_SEC 内完成) 的速率播放：
 * 短尾部保持温和打字机效果；数千字符的长尾部在几秒内完成而非以 MIN_STEP 爬行。
 */
const POST_STREAM_STEP = 5;
const POST_STREAM_DRAIN_SEC = 2.0;

/** 每帧最小展示字符数 — 防四舍五入停顿的进度保证 */
const MIN_STEP = 1;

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

  /** rAF 渲染循环 — 按速率匹配 + 缓冲垫恢复力播放队列 */
  const renderLoop = useCallback(() => {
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
  }, [streamDone, minDelay]);

  /**
   * 确保循环存活 — 循环在无事可做时自行停止（animationFrameRef → null）。
   * ensureLoop 复活它；addChunk/reset 调用它，使排队 chunk 或重置后重启不会被搁置
   */
  const ensureLoop = useCallback(() => {
    if (animationFrameRef.current === null) {
      animationFrameRef.current = requestAnimationFrame(renderLoop);
    }
  }, [renderLoop]);

  /** ensureLoop 的 ref — 供 addChunk 内部调用而不触发重新渲染 */
  const ensureLoopRef = useRef(ensureLoop);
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
  }, [ensureLoop]);

  return { addChunk, reset, update };
};
