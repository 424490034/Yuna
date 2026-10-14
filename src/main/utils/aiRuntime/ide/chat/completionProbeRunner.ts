/**
 * completionProbeRunner — 子代理完成度探测侧轮调度（薄接线层）
 *
 * 按退避时间表周期触发探测：每次 tick 组装提示词 → 执行侧轮 → 解析百分比回调。
 * 侧轮执行体（模型调用）由宿主注入，本模块只负责定时与生命周期。
 * 探测失败静默（不因探测异常影响子代理主流程）。
 */
import {
  buildCompletionProbePrompt,
  nextProbeDelayMs,
  parseCompletionPercent,
  type CompletionProbeInflightToolCall,
  type CompletionProbePreviousEstimate,
} from './completionProbeCore';

/** 探测调度选项 */
export interface CompletionProbeOptions {
  /** 停止信号（子代理任务终态/中止时 abort） */
  signal: AbortSignal;
  /** 探测是否应进行（子代理仍活跃；返回 false 时跳过本次 tick） */
  isRunning: () => boolean;
  /** 收集当前仍在生成中的工具调用 */
  getInflight: () => CompletionProbeInflightToolCall[];
  /** 执行一次侧轮探测，返回模型回复文本；失败返回 null（跳过） */
  probe: (promptText: string) => Promise<string | null>;
  /** 每次成功解析出百分比时回调 */
  onEstimate: (percent: number) => void;
  /** 探测异常日志（可选） */
  onError?: (error: unknown) => void;
}

/**
 * 启动完成度探测：按退避表调度，直到 signal abort。
 * 每次延迟自上一次探测结束起算，探测不重叠；活跃判定为假或解析失败均推进调度。
 */
export function startCompletionProbe(options: CompletionProbeOptions): void {
  const { signal } = options;
  if (signal.aborted) {
    return;
  }
  let step = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let previous: CompletionProbePreviousEstimate | undefined;
  let previousAt = 0;
  const probe = async (): Promise<void> => {
    if (!options.isRunning() || signal.aborted) {
      return;
    }
    try {
      const promptText = buildCompletionProbePrompt({
        inflight: options.getInflight(),
        ...(previous ? { previous } : {}),
      });
      const reply = await options.probe(promptText);
      if (signal.aborted || !reply) {
        return;
      }
      const percent = parseCompletionPercent(reply);
      if (percent === undefined) {
        return;
      }
      previous = {
        percent,
        agoText: formatAgo(Date.now() - previousAt),
      };
      previousAt = Date.now();
      options.onEstimate(percent);
    } catch (error) {
      if (!signal.aborted) {
        options.onError?.(error);
      }
    }
  };
  const schedule = (): void => {
    const delay = nextProbeDelayMs(step++);
    timer = setTimeout(() => {
      void probe().finally(() => {
        if (!signal.aborted) {
          schedule();
        }
      });
    }, delay);
    timer.unref?.();
  };
  schedule();
  signal.addEventListener(
    'abort',
    () => {
      if (timer) {
        clearTimeout(timer);
      }
    },
    { once: true },
  );
}

/** 人类可读的时长文案（用于「上次估计 X 前」；粗粒度即可） */
function formatAgo(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return 'moments';
  }
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  const hours = Math.round(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}
