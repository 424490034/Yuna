/**
 * asyncJobWidgetCore — 后台任务进度文案与小组件输入纯函数。
 * 数据全部来自任务真实状态、结果文本与管道输出，缺失字段不补造。
 */

/** 小组件输入类别（terminal/text/stat/meter 为已支持类型，其余类别由渲染层降级为文本） */
export type IdeAsyncJobWidgetKind = 'terminal' | 'text' | 'stat' | 'meter';

/** 后台任务小组件输入 */
export interface IdeAsyncJobWidgetInput {
  /** 组件类别 */
  kind: IdeAsyncJobWidgetKind | string;
  /** 展示标签 */
  label?: string;
  /** 文本内容（terminal/text 类） */
  text?: string;
  /** 数值（stat/meter 类） */
  value?: number;
  /** 数值上限（meter 类） */
  max?: number;
  /** 数值单位 */
  unit?: string;
  /** 无法结构化展示时的文本回退 */
  fallbackText?: string;
}

/** 小组件与进度派生的最小任务字段 */
export interface AsyncJobWidgetSource {
  /** 任务状态 */
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  /** 开始时间（毫秒） */
  startTime: number;
  /** 结束时间（毫秒） */
  endTime?: number;
  /** 截止时间（毫秒） */
  deadlineAt?: number;
}

/** 输出尾部字符上限 */
export const SNAPSHOT_TAIL_CHARS = 4000;

/**
 * 截取输出尾部并报告是否截断。
 * @param text 输出文本
 * @returns 尾部文本与是否截断
 */
export function tailOutput(text: string): { text: string; truncated: boolean } {
  if (text.length <= SNAPSHOT_TAIL_CHARS) {
    return { text, truncated: false };
  }
  return { text: text.slice(-SNAPSHOT_TAIL_CHARS), truncated: true };
}

/**
 * 字节数转可读文本。
 * @param bytes 字节数
 * @returns 可读大小
 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 毫秒转可读时长。
 * @param ms 毫秒
 * @returns 可读时长
 */
function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) {
    return `${minutes}m${rest > 0 ? ` ${rest}s` : ''}`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours}h${minutes % 60 > 0 ? ` ${minutes % 60}m` : ''}`;
}

/**
 * 生成进度说明文本。
 * @param job 任务字段
 * @param bytes 输出字节数
 * @param now 当前毫秒
 * @returns 进度文案
 */
export function buildProgressText(job: AsyncJobWidgetSource, bytes: number, now: number): string {
  const end = job.endTime ?? now;
  const duration = formatDuration(Math.max(0, end - job.startTime));
  const size = formatBytes(bytes);
  switch (job.status) {
    case 'running':
      return `运行中 · ${duration} · 输出 ${size}`;
    case 'completed':
      return `已完成 · 用时 ${duration} · 输出 ${size}`;
    case 'failed':
      return `失败 · 用时 ${duration}`;
    case 'cancelled':
      return `已取消 · 用时 ${duration}`;
    default:
      return duration;
  }
}

/**
 * 派生小组件输入：文本恒有，统计按字节数，进度仅在有限截止时间下生成。
 * @param job 任务字段
 * @param output 输出文本与字节数
 * @param truncated 是否截断
 * @param now 当前毫秒
 * @returns 小组件输入
 */
export function buildWidgetInputs(
  job: AsyncJobWidgetSource,
  output: { text: string; bytes: number; dropped: boolean },
  truncated: boolean,
  now: number,
): IdeAsyncJobWidgetInput[] {
  const tail = tailOutput(output.text);
  const fallback = job.status === 'running' ? '任务仍在运行，暂无输出尾。' : '任务无输出。';
  const widgets: IdeAsyncJobWidgetInput[] = [
    {
      kind: 'terminal',
      label: '输出',
      text: tail.text || fallback,
      fallbackText: fallback,
    },
    {
      kind: 'stat',
      label: '输出大小',
      value: output.bytes,
      unit: 'B',
      fallbackText: `输出大小 ${formatBytes(output.bytes)}`,
    },
  ];
  if (job.status === 'running' && job.deadlineAt !== undefined) {
    const total = job.deadlineAt - job.startTime;
    if (total > 0) {
      widgets.push({
        kind: 'meter',
        label: '截止进度',
        value: Math.max(0, now - job.startTime),
        max: total,
        unit: 'ms',
        fallbackText: '无可用截止进度。',
      });
    }
  }
  if (truncated) {
    widgets.push({
      kind: 'text',
      label: '截断提示',
      text: `输出仅展示末尾 ${SNAPSHOT_TAIL_CHARS} 字符。`,
      fallbackText: '输出已截断。',
    });
  }
  return widgets;
}
