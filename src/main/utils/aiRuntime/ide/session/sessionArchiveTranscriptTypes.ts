/**
 * archive 转录视图类型与常量
 *
 * 口径：
 * - 转录按轮次分组，用户消息开启一轮；预算只约束字符数，默认约一千 token；
 * - detail 支持全局级别、auto 与按记录种类单独指定；
 * - turns 支持单轮、区间与负数倒数（-1 为最后一轮）。
 */

/** 转录记录种类 */
export type TranscriptKind = 'user' | 'assistant' | 'thinking' | 'call' | 'result';

/** 单类记录的展示级别 */
export type TranscriptDetail = 'omit' | 'brief' | 'normal' | 'full';

/** 请求的展示级别：全局级别、auto，或按种类指定（auto 交给预算选择） */
export type TranscriptDetailRequest =
  | TranscriptDetail
  | 'auto'
  | Partial<Record<TranscriptKind, TranscriptDetail | 'auto'>>;

/** 轮次选择：单轮、闭区间，负数从末尾倒数 */
export type TranscriptTurns = number | readonly [number, number];

/** 每一类的实际展示级别 */
export type ArchiveTranscriptDetails = Record<TranscriptKind, TranscriptDetail>;

/** 默认预算（字符，约一千 token） */
export const DEFAULT_TRANSCRIPT_BUDGET = 4000;

/** 预算下限（字符） */
export const MIN_TRANSCRIPT_BUDGET = 500;

/** 预算上限（字符） */
export const MAX_TRANSCRIPT_BUDGET = 1_000_000;

/** 全部记录种类（顺序即详情输出顺序） */
export const TRANSCRIPT_KINDS: readonly TranscriptKind[] = [
  'user',
  'assistant',
  'thinking',
  'call',
  'result',
];

/** 全部可请求级别（auto 在前） */
export const TRANSCRIPT_LEVELS: readonly (TranscriptDetail | 'auto')[] = [
  'auto',
  'omit',
  'brief',
  'normal',
  'full',
];

/** 转录查看入参 */
export interface ArchiveTranscriptInput {
  /** 会话线程 id 或会话文件路径 */
  id: string;
  /** 会话存储根 */
  sessionsRoot: string;
  /** 限定工作区键（缺省按 id 扫描会话存储定位） */
  workspaceKey?: string;
  /** 展示级别，缺省 auto */
  detail?: TranscriptDetailRequest;
  /** 字符预算，缺省 4000 */
  budget?: number;
  /** 轮次选择，缺省全部（受预算约束） */
  turns?: TranscriptTurns;
}

/** 转录查看结果 */
export interface ArchiveTranscriptView {
  /** 会话线程 id */
  threadId: string;
  /** 会话文件绝对路径 */
  file: string;
  /** 会话标题 */
  title: string;
  /** 视图包含的轮次数 */
  turns: number;
  /** 视图渲染的记录数 */
  records: number;
  /** 为适配预算从中间省略的记录数 */
  omitted: number;
  /** 每一类的实际展示级别 */
  detail: ArchiveTranscriptDetails;
  /** 渲染文本 */
  text: string;
  /** 是否因预算/轮次窗口未读到更早记录 */
  truncated: boolean;
  /** 实际读取的字节数 */
  bytesRead: number;
  /** 会话文件总字节数 */
  totalBytes: number;
  /** 按字符估算的 token 数 */
  estimatedTokens: number;
  /** 跳过的损坏行数 */
  corruptLines: number;
}

/** 渲染项种类（note 为交换之外的一行事件） */
export type TranscriptItemKind = TranscriptKind | 'note';

/** 工具调用结果 */
export interface TranscriptCallResult {
  /** 结果正文 */
  text: string;
  /** 是否失败 */
  isError: boolean;
  /** 结果时间 */
  at: number;
}

/** 渲染项 */
export interface TranscriptItem {
  /** 种类 */
  kind: TranscriptItemKind;
  /** 时间戳 */
  at: number;
  /** 正文 */
  text: string;
  /** 工具名（call/result） */
  tool?: string;
  /** 调用 id（call/result 配对） */
  toolCallId?: string;
  /** 调用入参 */
  args?: unknown;
  /** 是否带有调用入参 */
  hasArgs?: boolean;
  /** 调用结果 */
  result?: TranscriptCallResult;
  /** 结果是否失败（独立 result 项） */
  isError?: boolean;
  /** 事件标签（note 项） */
  note?: string;
}

/** 一轮转录 */
export interface TranscriptTurn {
  /** 轮次编号；全文从 1 开始，0 为首个用户消息之前，负数表示倒数 */
  number: number;
  /** 轮内记录 */
  items: TranscriptItem[];
}

/** 预算裁剪的最小单位 */
export interface TranscriptBlock {
  /** 渲染文本 */
  text: string;
  /** 包含的记录数 */
  records: number;
  /** 该块开启的轮次（用户块） */
  prompt?: number;
}
