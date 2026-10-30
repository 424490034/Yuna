// smoothStreamPlayout — 流式平滑输出的配置、分词器与调优常量
import type { MutableRefObject } from 'react';

/** hook 配置项 */
export interface UseSmoothStreamOptions {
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
export const segmenter = new Intl.Segmenter(languages);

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
export const SUSTAINED_MIN_MS = 1000;

/**
 * 缓冲垫深度（约等于显示延迟，秒）按流自适应：观察到的停顿时长的衰减峰值，
 * 钳制在 [FLOOR, CAP] 区间。
 *  - FLOOR：任何提供者的最小缓冲垫 — 低于感知阈值的帧量化/抖动底；平滑提供者保持在此。
 *  - CAP：UX 策略预算 — 为平滑性交易的最大稳态延迟（非通用常量，按产品调优）。
 *  - 间隙仅在超过 max(ARM_ABS_MIN, ARM_FACTOR × 近期中位间隙) 时算作"停顿"并武装缓冲垫 —
 *    相对于流自身的节奏，避免误判真正慢但稳定的提供者为停顿。
 *  - 快攻击（一次停顿立即武装），慢释放（在 RELEASE 内衰减，使缓冲垫仍为下次周期性停顿就绪）。
 */
export const TARGET_DELAY_FLOOR_SEC = 0.08;
export const TARGET_DELAY_CAP_SEC = 0.8;
export const STALL_ARM_ABS_MIN_SEC = 0.25;
export const STALL_ARM_FACTOR = 6;
export const STALL_RELEASE_SEC = 6;
export const GAP_SAMPLES = 32;

/** 队列向 target 比例拉近的时间常数 — 远大于帧 dt，确保控制器阻尼良好（无振荡） */
export const RELAX_SEC = 0.3;

/** 硬延迟上限 — 相对于实时模型的最大积压量 */
export const MAX_BACKLOG = 400;

/** rAF 在后台标签页不触发；恢复时 dt 会巨大并耗尽整个队列。钳制以使隐藏→可见标签页平滑恢复 */
export const MAX_FRAME_DT_MS = 100;

/**
 * 上游流结束后不再有新到达，rate_est 衰减至约 0。
 * 尾部以 max(POST_STREAM_STEP 每帧, 足够在 POST_STREAM_DRAIN_SEC 内完成) 的速率播放：
 * 短尾部保持温和打字机效果；数千字符的长尾部在几秒内完成而非以 MIN_STEP 爬行。
 */
export const POST_STREAM_STEP = 5;
export const POST_STREAM_DRAIN_SEC = 2.0;

/** 每帧最小展示字符数 — 防四舍五入停顿的进度保证 */
export const MIN_STEP = 1;

/** 渲染循环所需的引用集合 */
export interface SmoothStreamLoopRefs {
  /** 待播放的字形队列 */
  chunkQueueRef: MutableRefObject<string[]>;
  /** rAF 句柄 */
  animationFrameRef: MutableRefObject<number | null>;
  /** 已展示的完整文本 */
  displayedTextRef: MutableRefObject<string>;
  /** 上一帧时间戳 */
  lastFrameTimeRef: MutableRefObject<number>;
  /** 持续速率累加器：自首个 chunk 以来的字形数 */
  totalCharsRef: MutableRefObject<number>;
  /** 首 chunk 时间戳（-1 = 尚无） */
  firstChunkTRef: MutableRefObject<number>;
  /** 观察到的停顿时长（秒）的衰减峰值 */
  stallEstRef: MutableRefObject<number>;
  /** 帧间低于 1 字形/帧的播放预算累积 */
  creditRef: MutableRefObject<number>;
  /** 最近一次到达时间戳 */
  lastArrivalTRef: MutableRefObject<number>;
  /** 每次文本更新回调 */
  onUpdateRef: MutableRefObject<(text: string) => void>;
  /** 确保循环存活的引用 */
  ensureLoopRef: MutableRefObject<() => void>;
}
