/**
 * 落库 / 发送双向核验
 *
 * 目标：校验「落库条目序列」与「发送派生序列」是否一致；
 * 不一致时只告警不阻断（本模块不抛异常，返回报告由调用方决定处置）。
 *
 * 核验项：
 * - 落库存在但派生缺失的消息条目 → missing-entry；
 * - 落库顺序与派生顺序不一致 → order-mismatch；
 * - 同一条目派生正文与落库正文不一致（未被压缩遮蔽 / 未被裁剪）→ content-mismatch；
 * - 工具调用与工具结果配对断裂 → broken-tool-pair；
 * - 压缩遮蔽范围与派生不一致（被遮蔽内容仍被发送）→ shadow-mismatch。
 */
import type { ModelMessage } from 'ai';
import { deriveContextView } from './buildContext';
import {
  blocksFromModelMessage,
  comparableMessageContent,
  comparableTextOfBlocks,
} from './messageBlocks';
import { isMessageEntry, type ContextEntry, type MessageContentBlock } from './types';

/** 一致性问题码 */
export type ConsistencyIssueCode =
  | 'missing-entry'
  | 'order-mismatch'
  | 'content-mismatch'
  | 'broken-tool-pair'
  | 'shadow-mismatch';

/** 一致性问题 */
export interface ConsistencyIssue {
  /** 问题码 */
  code: ConsistencyIssueCode;
  /** 人类可读说明 */
  message: string;
  /** 相关条目 id */
  entryId?: string;
  /** 期望值 */
  expected?: string;
  /** 实际值 */
  actual?: string;
}

/** 一致性核验报告 */
export interface ConsistencyReport {
  /** 是否完全一致（issues 为空时为 true） */
  ok: boolean;
  /** 问题清单 */
  issues: ConsistencyIssue[];
  /** 核验覆盖的落库消息条目数 */
  checkedCount: number;
}

/** 消息指纹：角色 + 正文（用 NUL 分隔，角色与正文拼接不产生歧义） */
function messageFingerprint(role: string, content: string): string {
  return `${role}\u0000${content}`;
}

/**
 * 消息正文文本（与账本条目同一投影口径）
 *
 * 结构化正文必须投影为文本再比对；直接 JSON 序列化会把
 * tool-result/blocks 的结构差异误判为 content-mismatch。
 */
function readMessageText(message: ModelMessage): string {
  if (typeof message.content === 'string') {
    return message.content;
  }
  // info 工具结果 text/json 包装差异按底层文本归一，避免同源输出被误判为不一致
  return comparableMessageContent(message);
}

/** 读取账本条目的可比较文本：有结构化块时按块归一，否则用存量正文投影。 */
function readEntryText(item: { content: string; blocks?: readonly MessageContentBlock[] }): string {
  return item.blocks !== undefined ? comparableTextOfBlocks(item.blocks) : item.content;
}

/** 稳定序列化：对象键排序后再比较，忽略 JSON 键顺序差异。 */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** 规整工具结果 output：字符串与 {type:'text',value} 视为同一投影。 */
function normalizeToolOutput(value: unknown): unknown {
  if (typeof value === 'string') {
    return { type: 'text', value };
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (record.type === 'text' || record.type === 'error-text') {
      return { type: record.type, value: typeof record.value === 'string' ? record.value : '' };
    }
    if (record.type === 'json') {
      return { type: 'json', value: record.value };
    }
    if (record.type === 'execution-denied') {
      return value;
    }
  }
  // info 其余对象/数组按 SDK 工具结果默认投影为 json，避免账本裸对象与出站 json 包装误判
  return { type: 'json', value };
}

/** 生成用于语义比较的块投影。 */
function comparableBlocks(blocks: readonly MessageContentBlock[]): unknown[] {
  return blocks.map((block) =>
    block.type === 'tool-result'
      ? {
          type: block.type,
          toolCallId: block.toolCallId,
          toolName: block.toolName,
          output: normalizeToolOutput(block.output),
        }
      : block,
  );
}

/** 结构化块语义相等：忽略对象键顺序、SDK 私有字段与 output 字符串/对象差异。 */
function sameMessageBlocks(
  expected: readonly MessageContentBlock[],
  actual: readonly MessageContentBlock[],
): boolean {
  return stableJson(comparableBlocks(expected)) === stableJson(comparableBlocks(actual));
}

/** 统计指纹出现次数 */
function countFingerprints(keys: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** 判定两组指纹的出现次数是否完全一致 */
function hasSameCounts(left: Map<string, number>, right: Map<string, number>): boolean {
  if (left.size !== right.size) {
    return false;
  }
  for (const [key, count] of left) {
    if (right.get(key) !== count) {
      return false;
    }
  }
  return true;
}

/**
 * 核验落库条目序列与发送派生序列的一致性
 *
 * @param entries 落库条目序列
 * @param derivedMessages 发送派生消息序列
 * @returns 一致性报告（不抛异常）
 */
export function checkEntryConsistency(
  entries: readonly ContextEntry[],
  derivedMessages: readonly ModelMessage[],
): ConsistencyReport {
  /** 问题清单 */
  const issues: ConsistencyIssue[] = [];
  /** 核验覆盖的落库消息条目数 */
  let checkedCount = 0;
  try {
    const view = deriveContextView(entries);
    // info 系统提示不是落库派生内容，核验时剔除后再比对
    const actual = derivedMessages.filter((message) => message?.role !== 'system');
    /** 派生侧指纹列表 */
    const actualKeys = actual.map((message) =>
      messageFingerprint(message.role, readMessageText(message)),
    );
    /** 视图侧指纹列表 */
    const expectedKeys = view.items.map((item) =>
      messageFingerprint(item.role, readEntryText(item)),
    );
    /** 派生侧指纹计数 */
    const actualCounts = countFingerprints(actualKeys);
    /** 视图侧指纹计数 */
    const expectedCounts = countFingerprints(expectedKeys);
    /** 两侧内容是否一致（仅排列不同即判为顺序问题） */
    const sameContent = hasSameCounts(actualCounts, expectedCounts);

    // info 逐位比对：角色不同判顺序不一致，正文不同判正文不一致
    const common = Math.min(view.items.length, actual.length);
    for (let index = 0; index < common; index += 1) {
      const expected = view.items[index];
      const message = actual[index];
      if (expected.role !== message.role) {
        issues.push({
          code: 'order-mismatch',
          entryId: expected.entryId,
          expected: expected.role,
          actual: message.role,
          message: `第 ${index} 位消息角色与落库顺序不一致`,
        });
        continue;
      }
      const actualText = readMessageText(message);
      const expectedText = readEntryText(expected);
      const actualBlocks = typeof message.content === 'string' ? null : blocksFromModelMessage(message).blocks;
      // info 文本投影受对象键顺序影响；结构化块语义相等时不算正文漂移
      if (
        expectedText === actualText ||
        expected.trimmed ||
        (expected.blocks !== undefined && actualBlocks !== null && sameMessageBlocks(expected.blocks, actualBlocks))
      ) {
        continue;
      }
      issues.push({
        code: sameContent ? 'order-mismatch' : 'content-mismatch',
        entryId: expected.entryId,
        expected: expectedText,
        actual: actualText,
        message: `第 ${index} 位消息正文与落库正文不一致`,
      });
    }

    // info 缺失条目：落库消息条目在派生序列中找不到同角色同正文的消息
    /** 已报告问题的条目 id（同一缺陷不重复告警） */
    const reported = new Set<string>();
    for (const issue of issues) {
      if (issue.entryId) {
        reported.add(issue.entryId);
      }
    }
    /** 派生侧剩余指纹计数（消耗式匹配） */
    const remaining = new Map(actualCounts);
    for (const item of view.items) {
      // info 已裁剪条目在视图里是占位符、在裁剪前出站序列里是原文：
      // info 正文指纹必然不同，但条目并未缺失，不能按 missing-entry 告警
      if (item.summary || item.trimmed || reported.has(item.entryId)) {
        continue;
      }
      const expectedText = readEntryText(item);
      const key = messageFingerprint(item.role, expectedText);
      const count = remaining.get(key) ?? 0;
      if (count > 0) {
        remaining.set(key, count - 1);
        continue;
      }
      reported.add(item.entryId);
      issues.push({
        code: 'missing-entry',
        entryId: item.entryId,
        expected: expectedText,
        message: '落库消息条目在发送派生序列中缺失',
      });
    }

    // info 派生序列多出消息
    if (actual.length > view.items.length) {
      issues.push({
        code: 'order-mismatch',
        expected: String(view.items.length),
        actual: String(actual.length),
        message: `发送派生序列比预期多出 ${actual.length - view.items.length} 条消息`,
      });
    }

    // info 工具配对断裂
    for (const id of view.brokenToolPairs) {
      issues.push({
        code: 'broken-tool-pair',
        entryId: id,
        message: '工具调用与工具结果配对断裂',
      });
    }

    // info 压缩遮蔽范围：被遮蔽条目的内容不应出现在派生序列中
    const shadowed = new Set(view.shadowedEntryIds);
    for (const entry of entries) {
      if (!isMessageEntry(entry) || !shadowed.has(entry.id)) {
        continue;
      }
      const entryText = readEntryText(entry);
      const key = messageFingerprint(entry.role, entryText);
      if ((actualCounts.get(key) ?? 0) > 0) {
        issues.push({
          code: 'shadow-mismatch',
          entryId: entry.id,
          expected: '不在发送视图',
          actual: entryText,
          message: '被压缩遮蔽的条目内容仍出现在发送派生序列中',
        });
      }
    }

    for (const entry of entries) {
      if (isMessageEntry(entry)) {
        checkedCount += 1;
      }
    }
  } catch (error) {
    // info 核验自身异常时只告警不阻断（以正文不一致承载「无法完成比对」的结论）
    issues.push({
      code: 'content-mismatch',
      message: `一致性核验过程异常，无法完成比对：${error instanceof Error ? error.message : String(error)}`,
    });
  }
  return { ok: issues.length === 0, issues, checkedCount };
}
