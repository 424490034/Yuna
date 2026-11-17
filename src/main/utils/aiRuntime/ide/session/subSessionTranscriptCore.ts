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

import { sanitizeTranscriptFilePart } from '../chat/subAgentTranscriptCore';
import { SUBAGENT_TOMBSTONE_SUFFIX } from '../chat/subagentTombstoneCore';
import {
  DEFAULT_SUB_SESSION_MAX_DEPTH,
  buildSubSessionTree,
} from './subSessionTreeCore';
import type { SubSessionRecord } from './subSessionTreeTypes';
import {
  isAdvisorTranscript,
  readJsonlTranscript,
  readMarkdownTranscript,
  resolveTranscriptFile,
} from './subSessionTranscriptReadCore';
import type {
  CollectSubSessionTranscriptsInput,
  SubSessionTranscriptCollection,
  SubSessionTranscriptRecord,
  SubSessionTranscriptUnreadable,
} from './subSessionTranscriptTypes';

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
    const base = {
      filePath: path.join(directory, name),
      key,
      agentId: file.agentId,
      parentKey,
      aborted,
      unreadable: context.unreadable,
    };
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
