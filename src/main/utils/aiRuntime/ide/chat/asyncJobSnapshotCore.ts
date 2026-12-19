/**
 * asyncJobSnapshotCore — 后台任务快照纯函数。
 * 将管理器内部任务行映射为渲染层可消费的只读快照，并派生程序分解、进度与小组件输入。
 * 数据全部来自任务真实状态、结果文本与管道输出，缺失字段不补造。
 */

import { buildShellJobTapeFields } from '../exec/shellCommandTapeCore';
import type { ShellCommandEntry, ShellCommandStepKind } from '../exec/shellCommandTapeCore';
import type { IdeAsyncJob } from './asyncJobManagerCore';
import { resolveJobLogSource, type IdeJobLogSource } from './asyncJobLogSourceCore';
import type { IdeAsyncJobFileChangeSummary } from './asyncJobFileChangeCore';
import {
  buildProgressText,
  buildWidgetInputs,
  tailOutput,
  type IdeAsyncJobWidgetInput,
} from './asyncJobWidgetCore';

export type { IdeAsyncJobWidgetInput } from './asyncJobWidgetCore';

/** 快照源任务（主进程任务行与 worker 作业登记均可提供，缺失字段不补造） */
export type IdeAsyncJobSnapshotSource = Pick<
  IdeAsyncJob,
  'id' | 'type' | 'status' | 'label' | 'startTime'
> & {
  /** 任务意图 */
  intent?: string;
  /** 任务完整命令文本（按程序分解的真实来源） */
  commandText?: string;
  /** 归属代理 id（任务树与文件变更归因键） */
  agentId?: string;
  /** 父代理 id（任务树嵌套键） */
  parentAgentId?: string;
  /** 文件变更摘要（编辑日志窗口汇总） */
  fileChanges?: IdeAsyncJobFileChangeSummary;
  /** 日志来源（缺省时按命令文本解析） */
  logSource?: IdeJobLogSource;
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
  /** 自动重试进行态文案（仅运行中子代理任务携带） */
  retryText?: string;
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
  /** 归属代理 id（主代理缺省；任务树与文件变更归因键） */
  agentId?: string;
  /** 父代理 id（子代理任务的派发者；任务树嵌套键） */
  parentAgentId?: string;
  /** 日志来源（重定向文件 / 管道） */
  logSource?: IdeJobLogSource;
  /** 文件变更摘要（编辑日志窗口汇总，仅本会话且有变更时给出） */
  fileChanges?: IdeAsyncJobFileChangeSummary;
  /** 开始时间（毫秒） */
  startTime: number;
  /** 结束时间（毫秒） */
  endTime?: number;
  /** 进度说明文本 */
  progressText: string;
  /** 输出/结果是否被截断 */
  truncated: boolean;
  /** 结果是否已投递或已被前台消费（客户端状态与投递事件同口径） */
  delivered: boolean;
  /** 结果是否仍在自动投递队列中 */
  deliveryPending: boolean;
  /** 按程序分解的 shell 命令步骤（仅 bash 任务且命令可分解时给出） */
  commands?: ShellCommandEntry[];
  /** 展示用当前/最后步骤文案 */
  step?: string;
  /** 步骤语义（当前执行 / 入口 / 最后完成） */
  stepKind?: ShellCommandStepKind;
  /** 小组件输入（按真实数据派生，缺失项不生成） */
  widgetInputs: IdeAsyncJobWidgetInput[];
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
  // info 自动重试文案并入进度行：运行行无需新增字段即可展示重试状态
  const progressText = buildProgressText(job, output.bytes, now);
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    label: job.label,
    ...(job.intent ? { intent: job.intent } : {}),
    ...(job.agentId ? { agentId: job.agentId } : {}),
    ...(job.parentAgentId ? { parentAgentId: job.parentAgentId } : {}),
    // info 日志来源：显式传入优先，否则按完整命令解析（无重定向即管道）
    logSource: job.logSource ?? resolveJobLogSource(job.commandText),
    ...(job.fileChanges ? { fileChanges: job.fileChanges } : {}),
    startTime: job.startTime,
    ...(job.endTime !== undefined ? { endTime: job.endTime } : {}),
    progressText: job.retryText ? `${progressText} · ${job.retryText}` : progressText,
    truncated,
    delivered: job.delivered === true,
    deliveryPending: job.deliveryPending === true,
    // info 仅 bash 任务做程序分解；完整命令优先，缺省回退标签
    ...buildShellJobTapeFields(job, now),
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
