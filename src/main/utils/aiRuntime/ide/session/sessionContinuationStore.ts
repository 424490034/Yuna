/**
 * 会话续写链存储适配
 *
 * 口径：只读取每个候选文件的 header 前缀（定长预筛），不解析 entry 正文；
 * 解析与链选逻辑由 sessionContinuationCore 承担，本层只做文件系统访问。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
  parseContinuationHead,
  resolveContinuationChain,
  type ContinuationHeadCandidate,
  type SessionContinuationResolution,
} from './sessionContinuationCore';

/** 头部预筛读取上限（header 单行 + 定宽 title slot 与续写字段的余量） */
export const SESSION_HEADER_PREFIX_BYTES = 4096;

/** 读取单个文件的 header 前缀候选（缺失/损坏/无 header 返回 undefined） */
export async function readContinuationHeadCandidate(
  file: string,
): Promise<ContinuationHeadCandidate | undefined> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(file, 'r');
    const buffer = Buffer.alloc(SESSION_HEADER_PREFIX_BYTES);
    const read = await handle.read(buffer, 0, buffer.length, 0);
    const head = parseContinuationHead(buffer.subarray(0, read.bytesRead).toString('utf-8'));
    if (!head) {
      return undefined;
    }
    return {
      file,
      threadId: head.threadId,
      createdAt: head.createdAt,
      ...(head.continuationOf ? { continuationOf: head.continuationOf } : {}),
    };
  } catch {
    // info 文件不可读：按非候选处理，不阻断其余会话恢复
    return undefined;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** 收集目录内全部 JSONL 会话文件的头部候选（并行有界读取，只读 header 前缀） */
export async function collectContinuationCandidates(
  directory: string,
): Promise<ContinuationHeadCandidate[]> {
  let names: string[];
  try {
    names = await fs.readdir(directory);
  } catch {
    // info 目录缺失：无候选
    return [];
  }
  const files = names
    .filter((name) => name.toLowerCase().endsWith('.jsonl'))
    .map((name) => path.join(directory, name));
  const heads = await Promise.all(files.map((file) => readContinuationHeadCandidate(file)));
  return heads.filter((head): head is ContinuationHeadCandidate => head !== undefined);
}

/**
 * 解析源会话的续写副本
 *
 * @param input 源会话目录、源文件路径、源线程 id 与源创建时间
 * @returns 最新副本结论；无续写副本返回 undefined
 */
export async function resolveContinuationForThread(input: {
  /** 源会话所在目录 */
  directory: string;
  /** 源会话文件路径（候选排除项） */
  baseFile: string;
  /** 源线程 id */
  threadId: string;
  /** 源会话创建时间（毫秒） */
  createdAt?: number;
}): Promise<SessionContinuationResolution | undefined> {
  const candidates = (await collectContinuationCandidates(input.directory)).filter(
    (candidate) => path.resolve(candidate.file) !== path.resolve(input.baseFile),
  );
  if (candidates.length === 0) {
    return undefined;
  }
  return resolveContinuationChain({
    threadId: input.threadId,
    candidates,
    ...(typeof input.createdAt === 'number' ? { since: input.createdAt } : {}),
  });
}
