/**
 * 后台任务结果投递消息构建：把同一次抽干的多条结果聚合为「一条」批量消息。
 * 单条结果沿用既有投递模板（目录键 agent.delivery.notice），
 * 多条结果走批量模板，避免每个任务各开一条投递、各占一轮。
 */

import { interpolatePromptVars, resolvePromptText } from '../prompts/builtinPromptCatalog';
// info 任务类型透传（投递载荷与渲染卡片元数据共用同一枚举）
import type { IdeAsyncJobType } from './asyncJobManagerCore';

/** 后台任务结果投递消息的种类标识 */
export const ASYNC_RESULT_KIND = 'async-result';

/** 单条后台任务结果的投递输入 */
export interface AsyncResultEntry {
  /** 任务 id（投递文案与卡片锚点） */
  jobId: string;
  /** 归属线程（投递路由键） */
  threadId: string;
  /** 任务类型（落库 meta 与卡片展示透传） */
  type: IdeAsyncJobType;
  /** 任务标签（命令摘要） */
  label?: string;
  /** 结算状态 */
  status: 'completed' | 'failed';
  /** 任务开始时间（卡片展示） */
  startTime: number;
  /** 结果正文（完成=输出、失败=错误文本） */
  result: string;
  /** 派发该任务的对话轮模型 id（投递轮透传，防回落默认模型） */
  modelId?: string;
}

/** 构建完成的批量投递消息（队列投递与渲染卡片共用） */
export interface BuiltAsyncResultMessage {
  /** 种类标识（队列分派与渲染路由共用） */
  kind: typeof ASYNC_RESULT_KIND;
  /** 投递文本（注入模型的最新 user 消息正文） */
  text: string;
  /** 本批次包含的任务摘要（落库 meta / 卡片数据源） */
  jobs: Array<{
    jobId: string;
    type: IdeAsyncJobType;
    label?: string;
    status: 'completed' | 'failed';
    startTime: number;
  }>;
  /** 是否多条合并（渲染层区分单条/批量文案） */
  multiple: boolean;
  /** 批次透传的模型 id（取首条，同批次同源） */
  modelId?: string;
}

/** 单条投递内联兜底框架（目录缺失/读取失败时使用） */
const SINGLE_NOTICE_FALLBACK =
  '[async-result] Background job {{jobId}}{{labelPart}} has finished (status: {{status}}).\n' +
  'This is the final output of a command that was auto-backgrounded earlier —\n' +
  'it has already finished. Do NOT re-run the command and do NOT redo work it already completed.\n' +
  'Resume your work using the result below: summarize/verify/fix as needed,\n' +
  'or briefly acknowledge if no further action is required.';

/** 多条投递内联框架（批量合并时每任务一段） */
const MULTI_NOTICE_FALLBACK =
  '[async-result] {{count}} background jobs have finished. Resume your work using the results below.\n' +
  'They have already finished. Do NOT re-run them and do NOT redo work they already completed.';

/**
 * 单条任务投递头（补齐投递消息的语义锚点）：
 * 投递消息若为裸命令输出，模型在新轮缺少上下文锚点，会把输出当新指令
 * 重新执行命令或重做已完成的工作；框架头显式声明来源与继续方式，模型据此只做收尾不再重跑。
 */
function formatSingleNotice(entry: AsyncResultEntry): string {
  const vars: Record<string, string> = {
    jobId: entry.jobId,
    labelPart: entry.label ? ` (${entry.label})` : '',
    status: entry.status,
  };
  const template =
    resolvePromptText('agent.delivery.notice')?.text ?? SINGLE_NOTICE_FALLBACK;
  return interpolatePromptVars(template, vars);
}

/** 多条任务投递头（声明批次内任务数与继续方式） */
function formatMultiNotice(count: number): string {
  return interpolatePromptVars(MULTI_NOTICE_FALLBACK, { count: String(count) });
}

/**
 * 构建批量投递消息：
 * 单条 → 既有单条模板（保持行为不变）；多条 → 批量模板 + 逐任务分段正文。
 * 空批次返回 null（队列分派据此跳过投递）。
 */
export function buildAsyncResultBatchMessage(
  entries: AsyncResultEntry[],
): BuiltAsyncResultMessage | null {
  if (entries.length === 0) {
    return null;
  }
  const jobs = entries.map((entry) => ({
    jobId: entry.jobId,
    type: entry.type,
    ...(entry.label ? { label: entry.label } : {}),
    status: entry.status,
    startTime: entry.startTime,
  }));
  const multiple = entries.length > 1;
  const text = multiple
    ? buildMultiText(entries)
    : `${formatSingleNotice(entries[0])}\n\n${entries[0].result}`;
  const modelId = entries.find((entry) => entry.modelId)?.modelId;
  return {
    kind: ASYNC_RESULT_KIND,
    text,
    jobs,
    multiple,
    ...(modelId ? { modelId } : {}),
  };
}

/** 多条批次正文拼装（任务分段 + 各自结果） */
function buildMultiText(entries: AsyncResultEntry[]): string {
  const head = formatMultiNotice(entries.length);
  const sections = entries.map((entry) => {
    const title = `── Job ${entry.jobId}${entry.label ? ` (${entry.label})` : ''} ──`;
    return `${title}\n${entry.result}`;
  });
  return `${head}\n\n${sections.join('\n\n')}`;
}
