/**
 * 外部会话导入核心
 *
 * 口径：
 * - 按来源选择转换器，统一逐条记录跳过原因；
 * - 无可读记录或无可用消息时抛出稳定错误码；
 * - 导入面包屑作为最后一个自定义条目，父指针接在末尾。
 */

import type { CustomEntry, SessionEntry } from './sessionEntriesCore';
import { parseAgyRecords } from './foreignSessionAgyCore';
import { parseClaudeRecords } from './foreignSessionClaudeCore';
import { parseCodexRecords } from './foreignSessionCodexCore';
import { foreignPreview, parseForeignJsonl } from './foreignSessionRecordCore';
import { translateForeignSessionTools } from './foreignSessionToolTranslationCore';
import {
  ForeignSessionError,
  type ForeignImportBreadcrumb,
  type ForeignParseResult,
  type ForeignSessionSource,
  type ForeignSkippedRecord,
} from './foreignSessionTypes';

/** 解析外部会话入参 */
export interface ParseForeignSessionInput {
  /** 来源 */
  source: ForeignSessionSource;
  /** 原始文本 */
  text: string;
  /** 来源会话 id 兜底 */
  sourceId?: string;
  /** 时间戳兜底 */
  fallbackTimestamp?: number;
  /** 标题覆盖（来自来源侧栏） */
  title?: string;
  /** 是否为紧凑转录（agy 参数被重编码） */
  compact?: boolean;
}

/**
 * 解析外部会话文本
 *
 * @param input 解析入参
 * @returns 解析结果
 */
export function parseForeignSession(input: ParseForeignSessionInput): ForeignParseResult {
  const skipped: ForeignSkippedRecord[] = [];
  const records = parseForeignJsonl(input.text, skipped);
  if (records.length === 0) {
    throw new ForeignSessionError('NO_READABLE_RECORDS', '外部会话没有可读记录');
  }
  const fallback = input.fallbackTimestamp ?? Date.now();
  const parsed =
    input.source === 'claude'
      ? parseClaudeRecords(records, skipped, fallback)
      : input.source === 'codex'
        ? parseCodexRecords(records, skipped, fallback)
        : parseAgyRecords(records, skipped, fallback, input.compact === true);
  if (parsed.entries.length === 0) {
    throw new ForeignSessionError('NO_IMPORTABLE_ENTRIES', '外部会话没有可导入的消息');
  }
  const title = foreignPreview(input.title);
  return {
    ...parsed,
    entries: translateForeignSessionTools(input.source, parsed.entries),
    sourceId: input.sourceId ?? parsed.sourceId,
    ...(title ? { title } : {}),
  };
}

/**
 * 构造导入面包屑条目
 *
 * @param breadcrumb 面包屑数据
 * @param parentId 父条目 id
 * @param timestamp 导入时间
 * @returns 自定义条目
 */
export function createForeignBreadcrumbEntry(input: {
  breadcrumb: ForeignImportBreadcrumb;
  parentId: string | null;
  timestamp: number;
}): CustomEntry {
  return {
    id: `foreign-import-${input.breadcrumb.source}-${input.timestamp}`,
    parentId: input.parentId,
    timestamp: input.timestamp,
    kind: 'custom',
    data: input.breadcrumb,
  };
}

/**
 * 把面包屑接到条目末尾
 *
 * @param entries 转换后的条目
 * @param breadcrumb 面包屑数据
 * @param importedAt 导入时间
 * @returns 含面包屑的完整条目
 */
export function appendForeignBreadcrumb(input: {
  entries: readonly SessionEntry[];
  breadcrumb: ForeignImportBreadcrumb;
  importedAt: number;
}): SessionEntry[] {
  const parentId = input.entries.at(-1)?.id ?? null;
  const breadcrumb = createForeignBreadcrumbEntry({
    breadcrumb: input.breadcrumb,
    parentId,
    timestamp: input.importedAt,
  });
  return [...input.entries, breadcrumb];
}

/**
 * 统计消息条数
 *
 * @param entries 条目序列
 * @returns 消息条数
 */
export function countForeignMessages(entries: readonly SessionEntry[]): number {
  return entries.reduce((total, entry) => (entry.kind === 'message' ? total + 1 : total), 0);
}
