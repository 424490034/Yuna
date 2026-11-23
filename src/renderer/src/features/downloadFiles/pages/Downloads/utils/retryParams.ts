import { buildTaskPrefill } from '../../../components/AddTaskDialog/prefill';
import { toLines } from '../../../components/AddTaskDialog/utils';
import type { TaskPrefillInput } from '../../../components/AddTaskDialog/types';
import type { TaskRequestPrefill } from '../../../../../apis/aria2/query';
import type { ReAddTaskOverrides } from '../../../../../apis/aria2/task';
import type { DownloadTaskView } from '../types';

/** 重试参数表单值 */
export type RetryParamValues = TaskPrefillInput;

/** 空重试参数初始值 */
export const EMPTY_RETRY_PARAM_VALUES: RetryParamValues = {
  url: '',
  dir: '',
  filename: '',
  split: 1,
  userAgent: '',
  referer: '',
  allProxy: '',
  cookie: '',
  authorization: '',
  headers: '',
};

/** 重试字段配置 */
export interface RetryFieldConfig {
  /** 字段名 */
  name: keyof RetryParamValues;
  /** 字段标签 */
  label: string;
  /** 是否独占整行 */
  full?: boolean;
  /** 输入占位符 */
  placeholder?: string;
  /** 输入类型 */
  kind?: 'number' | 'textarea';
}

/** 重试表单字段 */
export const RETRY_FIELDS: RetryFieldConfig[] = [
  { name: 'url', label: 'URL', full: true, placeholder: 'https://example.com/file' },
  { name: 'dir', label: 'Directory' },
  { name: 'filename', label: 'File name' },
  { name: 'split', label: 'Connections', kind: 'number' },
  { name: 'allProxy', label: 'Proxy', placeholder: '[http://][USER:PASSWORD@]HOST[:PORT]' },
  { name: 'userAgent', label: 'User-Agent' },
  { name: 'referer', label: 'Referer' },
  { name: 'cookie', label: 'Cookie' },
  { name: 'authorization', label: 'Authorization' },
  { name: 'headers', label: 'Custom header', full: true, kind: 'textarea' },
];

/** 逐条重试结果 */
export type RetryOutcome = 'success' | 'failed' | 'skipped';

/** 重试结果汇总 */
export interface RetryOutcomeSummary {
  /** 成功数 */
  succeeded: number;
  /** 失败数 */
  failed: number;
  /** 跳过数 */
  skipped: number;
}

/** 支持带参数重试的状态 */
const RETRYABLE_STATUSES = new Set(['error', 'removed']);

/** 支持带参数重试的任务类型 */
const RETRYABLE_TYPES = new Set(['http', 'ftp']);

/**
 * 将预填数据转换为表单值
 * @param prefill 任务预填数据
 * @returns 表单值
 */
export const toRetryParamValues = (
  prefill: TaskRequestPrefill,
): RetryParamValues => buildTaskPrefill(prefill);

/**
 * 构建重试覆盖参数
 * 文本字段始终提交，空字符串表示清除原选项；BT 任务不覆盖 URI
 * @param values 表单值
 * @param isBt 是否为 BT 任务
 * @returns 覆盖参数
 */
export const buildRetryOverrides = (
  values: RetryParamValues,
  isBt: boolean,
): ReAddTaskOverrides => {
  // 文本字段保持空值语义，交由后端清除对应原选项
  const overrides: ReAddTaskOverrides = {
    dir: values.dir ?? '',
    out: values.filename ?? '',
    userAgent: values.userAgent ?? '',
    referer: values.referer ?? '',
    allProxy: values.allProxy ?? '',
    cookie: values.cookie ?? '',
    authorization: values.authorization ?? '',
    headers: toLines(values.headers),
  };

  // 分片数仅提交有效数字
  if (
    typeof values.split === 'number' &&
    Number.isFinite(values.split) &&
    values.split > 0
  ) {
    overrides.split = Math.floor(values.split);
  }

  // 非 BT 任务允许替换下载链接
  if (!isBt) {
    const uris = toLines(values.url);
    if (uris.length > 0) {
      overrides.uris = uris;
    }
  }

  return overrides;
};

/**
 * 筛选支持带参数重试的任务
 * @param tasks 候选任务
 * @returns 状态为失败/已移除的 HTTP/FTP 任务
 */
export const filterRetryParamTasks = (
  tasks: DownloadTaskView[],
): DownloadTaskView[] =>
  tasks.filter(
    (task) =>
      RETRYABLE_STATUSES.has(task.status) && RETRYABLE_TYPES.has(task.type),
  );

/**
 * 汇总逐条重试结果
 * @param outcomes 重试结果
 * @returns 成功、失败与跳过数量
 */
export const summarizeRetryOutcomes = (
  outcomes: RetryOutcome[],
): RetryOutcomeSummary => ({
  succeeded: outcomes.filter((item) => item === 'success').length,
  failed: outcomes.filter((item) => item === 'failed').length,
  skipped: outcomes.filter((item) => item === 'skipped').length,
});

/** 批量重试参数 */
export interface RunRetryBatchParams {
  /** 待处理任务 */
  tasks: DownloadTaskView[];
  /** 起始索引 */
  startIndex: number;
  /** 覆盖参数 */
  overrides: ReAddTaskOverrides;
  /** 执行重试 */
  retry: (gid: string, overrides: ReAddTaskOverrides) => Promise<unknown>;
}

/**
 * 逐条执行重试并记录结果
 * @param params 批量重试参数
 * @returns 逐条结果
 */
export const runRetryBatch = async ({
  tasks,
  startIndex,
  overrides,
  retry,
}: RunRetryBatchParams): Promise<RetryOutcome[]> => {
  const outcomes: RetryOutcome[] = [];
  for (let i = startIndex; i < tasks.length; i += 1) {
    try {
      await retry(tasks[i].id, overrides);
      outcomes.push('success');
    } catch {
      outcomes.push('failed');
    }
  }
  return outcomes;
};
