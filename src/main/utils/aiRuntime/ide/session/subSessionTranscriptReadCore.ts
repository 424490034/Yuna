/**
 * 子会话 / 顾问转录读取核心
 *
 * 口径：
 * - JSONL 以首行为会话头，坏头上报、坏行计数；
 * - markdown 只做可读性判断，不解析结构化条目；
 * - 空文件返回 null，由调用方静默跳过。
 */

import * as fs from 'node:fs/promises';

import { SUBAGENT_TRANSCRIPT_SUFFIX } from '../chat/subAgentTranscriptCore';
import {
  inferLeaf,
  isSessionEntry,
  type SessionEntry,
} from './sessionEntriesCore';
import { parseHeaderLineSafe } from './sessionJsonlCore';
import type {
  SubSessionTranscriptRecord,
  SubSessionTranscriptUnreadable,
} from './subSessionTranscriptTypes';

/** 顾问转录前缀 */
const ADVISOR_PREFIX = '__advisor';

/** 判断文件是否为顾问转录 */
export function isAdvisorTranscript(agentId: string): boolean {
  return agentId.startsWith(ADVISOR_PREFIX);
}

/** 读取入参 */
interface ReadTranscriptInput {
  /** 文件绝对路径 */
  filePath: string;
  /** 转录键 */
  key: string;
  /** 转录 id */
  agentId: string;
  /** 父转录键 */
  parentKey: string | null;
  /** 是否已被显式停止 */
  aborted: boolean;
  /** 损坏上报收集器 */
  unreadable: SubSessionTranscriptUnreadable[];
}

/** 解析 JSONL 转录 */
export async function readJsonlTranscript(
  input: ReadTranscriptInput,
): Promise<SubSessionTranscriptRecord | null> {
  let text: string;
  try {
    text = await fs.readFile(input.filePath, 'utf8');
  } catch {
    input.unreadable.push({ key: input.key, filePath: input.filePath, reason: 'read-failed' });
    return null;
  }
  if (!text.trim()) {
    return null;
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const header = parseHeaderLineSafe(lines[0] ?? '');
  if (header.damaged || !header.threadId) {
    input.unreadable.push({ key: input.key, filePath: input.filePath, reason: 'invalid-header' });
    return null;
  }
  const entries: SessionEntry[] = [];
  let malformedRecords = 0;
  for (let index = 1; index < lines.length; index += 1) {
    const raw = lines[index].trim();
    if (!raw) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isSessionEntry(parsed)) {
        entries.push(parsed);
      } else {
        malformedRecords += 1;
      }
    } catch {
      malformedRecords += 1;
    }
  }
  const leafId = inferLeaf(entries);
  return {
    key: input.key,
    agentId: input.agentId,
    parentKey: input.parentKey,
    kind: isAdvisorTranscript(input.agentId) ? 'advisor' : 'subagent',
    format: 'jsonl',
    filePath: input.filePath,
    header: {
      threadId: header.threadId,
      workspaceKey: header.workspaceKey,
      createdAt: header.createdAt,
      title: header.title,
    },
    entryCount: entries.length,
    ...(leafId ? { leafId } : {}),
    aborted: input.aborted,
    malformedRecords,
  };
}

/** 解析 markdown 转录 */
export async function readMarkdownTranscript(
  input: ReadTranscriptInput,
): Promise<SubSessionTranscriptRecord | null> {
  let text: string;
  try {
    text = await fs.readFile(input.filePath, 'utf8');
  } catch {
    input.unreadable.push({ key: input.key, filePath: input.filePath, reason: 'read-failed' });
    return null;
  }
  if (!text.trim()) {
    return null;
  }
  return {
    key: input.key,
    agentId: input.agentId,
    parentKey: input.parentKey,
    kind: isAdvisorTranscript(input.agentId) ? 'advisor' : 'subagent',
    format: 'markdown',
    filePath: input.filePath,
    header: null,
    entryCount: 0,
    aborted: input.aborted,
    malformedRecords: 0,
  };
}

/** 识别转录文件格式 */
export function resolveTranscriptFile(
  name: string,
): { agentId: string; format: 'jsonl' | 'markdown' } | null {
  if (name.includes('.bak')) {
    return null;
  }
  if (name.endsWith(SUBAGENT_TRANSCRIPT_SUFFIX)) {
    const agentId = name.slice(0, -SUBAGENT_TRANSCRIPT_SUFFIX.length);
    return agentId ? { agentId, format: 'markdown' } : null;
  }
  if (name.endsWith('.jsonl')) {
    const agentId = name.slice(0, -'.jsonl'.length);
    return agentId ? { agentId, format: 'jsonl' } : null;
  }
  return null;
}
