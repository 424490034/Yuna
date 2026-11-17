/**
 * 子会话 / 顾问转录收集核心
 *
 * 口径：
 * - 以线程转录目录为根递归收集，父键取最近的已收集子会话；
 * - 顾问转录按文件名前缀识别，可选择排除；
 * - JSONL 坏头上报、坏行计数，空文件静默跳过。
 */

import type { Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';

import { SUBAGENT_TRANSCRIPT_SUFFIX, sanitizeTranscriptFilePart } from '../chat/subAgentTranscriptCore';
import { SUBAGENT_TOMBSTONE_SUFFIX } from '../chat/subagentTombstoneCore';
import {
  inferLeaf,
  isSessionEntry,
  type SessionEntry,
} from './sessionEntriesCore';
import { parseHeaderLineSafe } from './sessionJsonlCore';
import {
  DEFAULT_SUB_SESSION_MAX_DEPTH,
  buildSubSessionTree,
} from './subSessionTreeCore';
import type { SubSessionRecord } from './subSessionTreeTypes';
import type {
  CollectSubSessionTranscriptsInput,
  SubSessionTranscriptCollection,
  SubSessionTranscriptRecord,
  SubSessionTranscriptUnreadable,
} from './subSessionTranscriptTypes';

/** 顾问转录前缀 */
const ADVISOR_PREFIX = '__advisor';

/** 收集上下文 */
interface CollectContext {
  /** 已收集记录（键 → 记录） */
  records: Map<string, SubSessionTranscriptRecord>;
  /** 损坏转录 */
  unreadable: SubSessionTranscriptUnreadable[];
  /** 已访问真实目录（防符号链接回环） */
  seenDirs: Set<string>;
  /** 是否包含顾问转录 */
  includeAdvisors: boolean;
  /** 深度上限 */
  maxDepth: number;
}

/** 判断文件是否为顾问转录 */
function isAdvisorTranscript(agentId: string): boolean {
  return agentId.startsWith(ADVISOR_PREFIX);
}

/** 解析 JSONL 转录 */
async function readJsonlTranscript(input: {
  filePath: string;
  key: string;
  agentId: string;
  parentKey: string | null;
  aborted: boolean;
  unreadable: SubSessionTranscriptUnreadable[];
}): Promise<SubSessionTranscriptRecord | null> {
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
async function readMarkdownTranscript(input: {
  filePath: string;
  key: string;
  agentId: string;
  parentKey: string | null;
  aborted: boolean;
  unreadable: SubSessionTranscriptUnreadable[];
}): Promise<SubSessionTranscriptRecord | null> {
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
function resolveTranscriptFile(name: string): { agentId: string; format: 'jsonl' | 'markdown' } | null {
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

/** 递归扫描单个目录 */
async function scanDirectory(
  directory: string,
  parentKey: string | null,
  depth: number,
  context: CollectContext,
): Promise<void> {
  if (depth > context.maxDepth) {
    return;
  }
  const real = await fs.realpath(directory).catch(() => directory);
  if (context.seenDirs.has(real)) {
    return;
  }
  context.seenDirs.add(real);
  const entries: Dirent[] = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  const fileNames = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
  const childDirs = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const name of [...fileNames].sort()) {
    const file = resolveTranscriptFile(name);
    if (!file) {
      continue;
    }
    if (!context.includeAdvisors && isAdvisorTranscript(file.agentId)) {
      continue;
    }
    const key = parentKey ? `${parentKey}/${file.agentId}` : file.agentId;
    if (context.records.has(key)) {
      continue;
    }
    const aborted = fileNames.has(`${name}${SUBAGENT_TOMBSTONE_SUFFIX}`);
    const filePath = path.join(directory, name);
    const base = { filePath, key, agentId: file.agentId, parentKey, aborted, unreadable: context.unreadable };
    const record =
      file.format === 'jsonl'
        ? await readJsonlTranscript(base)
        : await readMarkdownTranscript(base);
    if (record) {
      context.records.set(key, record);
    }
  }
  for (const child of childDirs) {
    const childKey = parentKey ? `${parentKey}/${child}` : child;
    const nextParent = context.records.has(childKey) ? childKey : parentKey;
    await scanDirectory(path.join(directory, child), nextParent, depth + 1, context);
  }
}

/** 由转录记录回读树结构 */
function buildTranscriptTree(
  records: readonly SubSessionTranscriptRecord[],
  maxDepth: number,
) {
  const keys = new Set(records.map((record) => record.key));
  const nodes: SubSessionRecord[] = records.map((record) => ({
    threadId: record.key,
    parentThreadId: record.parentKey && keys.has(record.parentKey) ? record.parentKey : null,
    status: record.aborted ? 'killed' : 'active',
    ...(record.header?.workspaceKey ? { workspaceKey: record.header.workspaceKey } : {}),
    ...(record.header?.createdAt ? { createdAt: record.header.createdAt } : {}),
  }));
  return buildSubSessionTree(nodes, { maxDepth });
}

/**
 * 收集线程下的子会话与顾问转录
 *
 * @param input 收集入参
 * @returns 转录记录、树与损坏上报
 */
export async function collectSubSessionTranscripts(
  input: CollectSubSessionTranscriptsInput,
): Promise<SubSessionTranscriptCollection> {
  const maxDepth = input.maxDepth ?? DEFAULT_SUB_SESSION_MAX_DEPTH;
  const directory = path.join(
    path.resolve(input.transcriptsRoot),
    sanitizeTranscriptFilePart(input.threadId),
  );
  const context: CollectContext = {
    records: new Map(),
    unreadable: [],
    seenDirs: new Set(),
    includeAdvisors: input.includeAdvisors ?? true,
    maxDepth,
  };
  await scanDirectory(directory, null, 0, context);
  const records = [...context.records.values()].sort((left, right) => left.key.localeCompare(right.key));
  const malformedRecords = records.reduce((total, record) => total + record.malformedRecords, 0);
  return {
    threadId: input.threadId,
    directory,
    records,
    tree: buildTranscriptTree(records, maxDepth),
    unreadable: context.unreadable.sort((left, right) => left.key.localeCompare(right.key)),
    malformedRecords,
  };
}
