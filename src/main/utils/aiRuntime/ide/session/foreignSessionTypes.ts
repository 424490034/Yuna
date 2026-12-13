/**
 * 外部会话导入类型
 *
 * 口径：
 * - 只描述外部会话目录的只读解析结果与本地导入结果；
 * - 解析失败按记录逐条记录原因，不阻断其余可读记录；
 * - 导入面包屑只记录来源标识，不写入外部目录。
 */

import type { SessionEntry } from './sessionEntriesCore';

/** 支持的外部会话来源 */
export type ForeignSessionSource = 'claude' | 'codex' | 'agy';

/** 单条记录跳过原因 */
export type ForeignSkipReason =
  | 'malformed-line'
  | 'unsupported-record'
  | 'sidechain'
  | 'meta-record'
  | 'empty-content'
  | 'missing-required-field'
  | 'injected-context'
  | 'orphan-bash-output';

/** 跳过记录明细 */
export interface ForeignSkippedRecord {
  /** 记录所在行号（从 1 开始） */
  line: number;
  /** 跳过原因 */
  reason: ForeignSkipReason;
  /** 可读补充说明 */
  detail?: string;
}

/** 外部会话轻量元数据 */
export interface ForeignSessionInfo {
  /** 来源 */
  source: ForeignSessionSource;
  /** 来源会话 id */
  id: string;
  /** 来源会话文件绝对路径 */
  path: string;
  /** 来源会话记录的工作目录 */
  cwd: string;
  /** 标题（可选） */
  title?: string;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 修改时间（毫秒） */
  modifiedAt: number;
  /** 首条用户消息摘要（可选） */
  firstMessage?: string;
}

/** 外部记录解析结果 */
export interface ForeignParseResult {
  /** 来源 */
  source: ForeignSessionSource;
  /** 来源会话 id */
  sourceId: string;
  /** 解析出的标题（可选） */
  title?: string;
  /** 解析出的工作目录（可选） */
  cwd?: string;
  /** 转换后的本地条目 */
  entries: SessionEntry[];
  /** 跳过记录明细 */
  skipped: ForeignSkippedRecord[];
}

/** 导入面包屑数据 */
export interface ForeignImportBreadcrumb {
  /** 固定判别 */
  type: 'foreign_session_import';
  /** 来源 */
  source: ForeignSessionSource;
  /** 来源会话 id */
  sourceId: string;
  /** 来源会话文件路径 */
  sourcePath: string;
  /** 来源工作目录（可选） */
  sourceCwd?: string;
  /** 导入时间（毫秒） */
  importedAt: number;
}

/** 本地导入结果 */
export interface ForeignImportResult {
  /** 新会话线程 id */
  threadId: string;
  /** 本地会话文件绝对路径 */
  filePath: string;
  /** 导入后的标题 */
  title: string;
  /** 导入的消息条数 */
  messageCount: number;
  /** 跳过记录明细 */
  skipped: ForeignSkippedRecord[];
  /** 导入面包屑 */
  breadcrumb: ForeignImportBreadcrumb;
}

/** 外部会话错误码 */
export type ForeignSessionErrorCode =
  | 'UNKNOWN_SOURCE'
  | 'OUTSIDE_ROOT'
  | 'READ_FAILED'
  | 'NO_READABLE_RECORDS'
  | 'NO_IMPORTABLE_ENTRIES'
  | 'LOCAL_WRITE_FAILED';

/** 外部会话导入错误 */
export class ForeignSessionError extends Error {
  /** 稳定错误码 */
  readonly code: ForeignSessionErrorCode;

  /**
   * 构造错误
   *
   * @param code 错误码
   * @param message 可读消息
   */
  constructor(code: ForeignSessionErrorCode, message: string) {
    super(message);
    this.name = 'ForeignSessionError';
    this.code = code;
  }
}
