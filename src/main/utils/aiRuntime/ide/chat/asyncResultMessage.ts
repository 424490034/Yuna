/**
 * 后台任务结果投递消息构建：把同一次抽干的多条结果聚合为「一条」批量消息。
 * 单条结果沿用既有投递模板（目录键 agent.delivery.notice），
 * 多条结果走批量模板，避免每个任务各开一条投递、各占一轮。
 *
 * 投递消息的身份是「系统事件通知」而非用户发言：协议角色仍为 user（请求须以 user 结尾），
 * 但正文用 <system-notice> 信封显式声明非用户请求，模型据此只做收尾确认、不重跑已完成的工作。
 */

import { interpolatePromptVars, resolvePromptText } from '../prompts/builtinPromptCatalog';
// info 任务类型透传（投递载荷与渲染卡片元数据共用同一枚举）
import type { IdeAsyncJobType } from './asyncJobManagerCore';
import { truncateAsyncResult } from './async-job-delivery';

/** 后台任务结果投递消息的种类标识 */
export const ASYNC_RESULT_KIND = 'async-result';

/** 投递消息身份：系统事件通知（非用户请求）；落库 meta 与渲染层标注共用 */
export const ASYNC_RESULT_ORIGIN = 'system-notice';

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
  /** 完整原文 artifact 指针（缺省时从正文中的 local:// 指针提取） */
  artifactUrl?: string;
  /** 派发该任务的对话轮模型 id（投递轮透传，防回落默认模型） */
  modelId?: string;
  /**
   * 派发该任务的对话代次（入队时刻快照）。
   * 对话边界操作（重写 / 中止 / 线程删除）会推进代次，代次不匹配的条目属于已被作废的对话，
   * 抽干时判失效丢弃——即便任务 id 被复用、抑制标记被清除也不会误投递。
   */
  epoch: number;
  /**
   * 是否豁免对话代次守卫。
   * 常驻服务完成通知属例外：服务跨对话边界存活，其结束与「哪一轮对话」无关，
   * 对话重写后仍需送达（来源线程已删除时才丢弃）。豁免只放宽代次校验，不放宽线程存在性校验。
   */
  epochExempt?: boolean;
  /**
   * info 是否为外部宿主暂存后合并的结果。
   * 暂存阶段投递回执已结算，合并时不再按管理器抑制状态判失效。
   */
  deferred?: boolean;
}

/** 构建完成的批量投递消息（队列投递与渲染卡片共用） */
export interface BuiltAsyncResultMessage {
  /** 种类标识（队列分派与渲染路由共用） */
  kind: typeof ASYNC_RESULT_KIND;
  /** 投递文本（注入模型的最新 user 消息正文；= 系统事件信封 + 结果正文） */
  text: string;
  /**
   * 系统事件信封（模型侧框架文本；不含结果正文）。
   * 落库到 meta 供渲染层剥离——信封是写给模型的指令，不得出现在用户可见的卡片正文里。
   */
  notice: string;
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
  /** 投递消息身份（系统事件通知） */
  origin: typeof ASYNC_RESULT_ORIGIN;
  /** 批次所属对话代次（派发前二次校验；代次变更即丢弃不开轮） */
  epoch: number;
  /**
   * 批次是否豁免对话代次守卫（常驻服务完成通知为真）。
   * 服务跨对话边界存活：对话重写后其结束通知仍需送达。
   */
  epochExempt: boolean;
}

/** 单条投递内联兜底框架（目录缺失/读取失败时使用） */
const SINGLE_NOTICE_FALLBACK =
  '<system-notice>\n' +
  'Background job {{jobId}}{{labelPart}} has finished (status: {{status}}).\n' +
  'This is a system event, not a new user request.\n' +
  'The command was auto-backgrounded earlier and has already finished: do NOT re-run it,\n' +
  'and do NOT redo work it already completed.\n' +
  'If the wrap-up is already done, reply with one short confirmation only —\n' +
  'do NOT start new work and do NOT re-verify what the output already shows.\n' +
  '</system-notice>';

/** 多条投递内联框架（批量合并时每任务一段） */
const MULTI_NOTICE_FALLBACK =
  '<system-notice>\n' +
  '{{count}} background jobs have finished. This is a system event, not a new user request.\n' +
  'They have already finished. Do NOT re-run them and do NOT redo work they already completed.\n' +
  'If the wrap-up is already done, reply with one short confirmation only —\n' +
  'do NOT start new work and do NOT re-verify what the outputs already show.\n' +
  '</system-notice>';

/**
 * 单条任务投递头（补齐投递消息的语义锚点）：
 * 投递消息是系统事件而非用户发言——裸命令输出会让模型在新轮缺少上下文锚点，
 * 把输出当成新指令重新执行或重做已完成的工作；信封头显式声明来源与非请求语义，
 * 模型据此只做收尾确认，不再重跑。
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

/** 多条任务投递头（声明批次内任务数与非请求语义） */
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
  // info 信封与结果正文分离：信封只给模型看（声明系统事件语义），结果正文是用户要看的原始输出
  const notice = multiple
    ? formatMultiNotice(entries.length)
    : formatSingleNotice(entries[0]);
  const result = multiple
    ? buildMultiSections(entries)
    : truncateAsyncResult(entries[0].result, entries[0].artifactUrl).text;
  const modelId = entries.find((entry) => entry.modelId)?.modelId;
  return {
    kind: ASYNC_RESULT_KIND,
    text: `${notice}\n\n${result}`,
    notice,
    jobs,
    multiple,
    ...(modelId ? { modelId } : {}),
    origin: ASYNC_RESULT_ORIGIN,
    // info 批次代次取首条：同批条目同源（入队时刻同一代次），代次由抽干时的一致性保证
    epoch: entries[0].epoch,
    // info 任一条目豁免代次守卫即整批豁免（常驻服务完成通知与后台任务结果不同批）
    epochExempt: entries.some((entry) => entry.epochExempt === true),
  };
}

/** 多条批次正文拼装（任务分段 + 各自结果；逐条按内联上限裁剪） */
function buildMultiSections(entries: AsyncResultEntry[]): string {
  const sections = entries.map((entry) => {
    const title = `── Job ${entry.jobId}${entry.label ? ` (${entry.label})` : ''} ──`;
    return `${title}\n${truncateAsyncResult(entry.result, entry.artifactUrl).text}`;
  });
  return sections.join('\n\n');
}
