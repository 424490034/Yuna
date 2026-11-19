/**
 * asyncJobSnapshotCore — 后台任务快照纯函数。
 * 将管理器内部任务行映射为渲染层可消费的只读快照，并派生 text/stat/meter 小组件输入。
 * 数据全部来自任务真实状态、结果文本与管道输出，缺失字段不补造。
 */

import type { IdeAsyncJob } from './asyncJobManagerCore';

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

/** 快照源任务（主进程任务行与 worker 作业登记均可提供，缺失字段不补造） */
export type IdeAsyncJobSnapshotSource = Pick<
  IdeAsyncJob,
  'id' | 'type' | 'status' | 'label' | 'startTime'
> & {
  /** 任务意图 */
  intent?: string;
  /** 结束时间（毫秒） */
  endTime?: number;
  /** 截止时间（毫秒） */
  deadlineAt?: number;
  /** 结算结果文本 */
  resultText?: string;
  /** 失败原因文本 */
  errorText?: string;
  /** 结果是否已投递或已被前台消费 */
  delivered?: boolean;
  /** 结果是否仍在自动投递队列中 */
  deliveryPending?: boolean;
  /** 输出管道（主进程任务行提供） */
  streams?: IdeAsyncJob['streams'];
};

/** 后台任务快照（渲染层后台任务面板数据源） */
export interface IdeAsyncJobSnapshot {
  /** 任务 id */
  id: string;
  /** 任务类型 */
  type: string;
  /** 任务状态 */
  status: IdeAsyncJob['status'];
  /** 任务标签 */
  label: string;
  /** 任务意图 */
  intent?: string;
  /** 开始时间（毫秒） */
  startTime: number;
  /** 结束时间（毫秒） */
  endTime?: number;
  /** 进度说明文本 */
  progressText: string;
  /** 输出/结果是否被截断 */
  truncated: boolean;
  /** 结果是否已投递或已被前台消费（客户端状态与投递事件同源） */
  delivered: boolean;
  /** 结果是否仍在自动投递队列中 */
  deliveryPending: boolean;
  /** 小组件输入（按真实数据派生，缺失项不生成） */
  widgetInputs: IdeAsyncJobWidgetInput[];
}

/** 输出尾部字符上限 */
const SNAPSHOT_TAIL_CHARS = 4000;

/** 字节数转可读文本 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 毫秒转可读时长 */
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

/** 读取管道输出文本与字节数（管道未挂载时返回空） */
function readStreamOutput(job: IdeAsyncJobSnapshotSource): { text: string; bytes: number; dropped: boolean } {
  if (!job.streams) {
    return { text: '', bytes: 0, dropped: false };
  }
  const chunks: string[] = [];
  let bytes = 0;
  let dropped = false;
  for (const info of job.streams.list()) {
    bytes += info.total;
    const chunk = job.streams.read(info.id);
    if (!chunk) {
      continue;
    }
    if (chunk.start > 0) {
      dropped = true;
    }
    chunks.push(chunk.data.toString('utf8'));
  }
  return { text: chunks.join(''), bytes, dropped };
}

/** 读取任务输出文本（运行中优先管道输出，结算后取结果/错误文本） */
function readJobOutput(job: IdeAsyncJobSnapshotSource): { text: string; bytes: number; dropped: boolean } {
  if (job.status === 'running') {
    return readStreamOutput(job);
  }
  const text =
    job.status === 'completed' ? (job.resultText ?? '') : (job.errorText ?? '');
  return { text, bytes: Buffer.byteLength(text, 'utf8'), dropped: false };
}

/** 截取输出尾部并报告是否截断 */
function tailOutput(text: string): { text: string; truncated: boolean } {
  if (text.length <= SNAPSHOT_TAIL_CHARS) {
    return { text, truncated: false };
  }
  return { text: text.slice(-SNAPSHOT_TAIL_CHARS), truncated: true };
}

/** 生成进度说明文本 */
function buildProgressText(job: IdeAsyncJobSnapshotSource, bytes: number, now: number): string {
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

/** 派生小组件输入：文本恒有，统计按字节数，进度仅在有限截止时间下生成 */
function buildWidgetInputs(
  job: IdeAsyncJobSnapshotSource,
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

/**
 * 构建单个后台任务快照。
 * @param job 任务行
 * @param now 当前时间（测试注入）
 */
export function buildIdeAsyncJobSnapshot(
  job: IdeAsyncJobSnapshotSource,
  now = Date.now(),
): IdeAsyncJobSnapshot {
  const output = readJobOutput(job);
  const tail = tailOutput(output.text);
  const truncated = tail.truncated || output.dropped;
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    label: job.label,
    ...(job.intent ? { intent: job.intent } : {}),
    startTime: job.startTime,
    ...(job.endTime !== undefined ? { endTime: job.endTime } : {}),
    progressText: buildProgressText(job, output.bytes, now),
    truncated,
    delivered: job.delivered === true,
    deliveryPending: job.deliveryPending === true,
    widgetInputs: buildWidgetInputs(job, output, truncated, now),
  };
}

/**
 * 构建任务列表快照（保持传入顺序）。
 * @param jobs 任务行列表
 * @param now 当前时间（测试注入）
 */
export function buildIdeAsyncJobSnapshots(
  jobs: readonly IdeAsyncJobSnapshotSource[],
  now = Date.now(),
): IdeAsyncJobSnapshot[] {
  return jobs.map((job) => buildIdeAsyncJobSnapshot(job, now));
}
