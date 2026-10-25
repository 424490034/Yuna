/**
 * 记忆 LLM 重写服务：扫描记忆目录、调用 LLM 重写、失败降级、上限淘汰并持久化
 *
 * 真实链路：抽取写入后按需触发；LLM 输出经校验覆盖目标文件并删除被归并文件，
 * 模型不可用时走确定性合并，任何情况下都不阻断会话主链路。
 */

import path from 'node:path';
import {
  MEMORY_DIR,
  forgetMemoryFiles,
  readMemoryTopicFile,
  rebuildUserProfile,
  scanMemoryTopicFiles,
  writeMemoryTopicFile,
} from './memdir';
import { planMemoryEviction } from './memoryEvictionCore';
import {
  REWRITE_MAX_CHARS,
  REWRITE_MAX_GROUPS,
  REWRITE_MAX_LINES,
  REWRITE_SIMILARITY,
  selectMemoryRewriteGroups,
  type MemoryFileSnapshot,
  type MemoryRewriteOptions,
} from './memoryRewriteCore';
import {
  buildFallbackMemoryNote,
  buildMemoryRewritePrompt,
  capMemoryRewriteNote,
  parseMemoryRewriteResponse,
  type MemoryRewriteNote,
} from './memoryRewriteTextCore';

/** 单次重写输出 token 预算 */
const REWRITE_MAX_OUTPUT_TOKENS = 4096;

/** LLM 生成入参 */
export interface MemoryRewriteGenerateInput {
  /** 系统提示 */
  system: string;
  /** 用户提示 */
  prompt: string;
  /** 输出 token 上限 */
  maxOutputTokens: number;
  /** 采样温度 */
  temperature: number;
}

/** LLM 生成函数（生产接入真实模型，测试注入替身） */
export type MemoryRewriteGenerator = (
  input: MemoryRewriteGenerateInput,
) => Promise<string>;

/** 记忆巩固服务选项 */
export interface MemoryConsolidationOptions extends MemoryRewriteOptions {
  /** 文件数上限 */
  maxFiles?: number;
}

/** 巩固入参 */
export interface MemoryConsolidationInput {
  /** 工作区根 */
  root: string;
  /** LLM 生成函数；缺省直接走规则路径 */
  generate?: MemoryRewriteGenerator;
  /** 当前时间（毫秒） */
  now?: number;
  /** 巩固选项 */
  options?: MemoryConsolidationOptions;
}

/** 巩固统计 */
export interface MemoryConsolidationStats {
  /** 成功重写组数 */
  rewritten: number;
  /** 被归并删除的文件数 */
  mergedFiles: number;
  /** 因超上限淘汰的文件数 */
  evicted: number;
  /** LLM 调用次数 */
  llmCalls: number;
  /** LLM 失败次数 */
  llmFailures: number;
  /** 走规则降级的组数 */
  fallbackUsed: number;
}

/** 剥离 frontmatter，返回正文 */
function bodyOf(raw: string): string {
  return /^---[\s\S]*?\n---\n\n([\s\S]*)$/.exec(raw)?.[1] ?? raw;
}

/** 读取记忆目录快照（不截断，确保超限淘汰能看到全部文件） */
async function readSnapshots(root: string): Promise<MemoryFileSnapshot[]> {
  const headers = await scanMemoryTopicFiles(
    path.join(root, MEMORY_DIR),
    Number.MAX_SAFE_INTEGER,
  );
  const settled = await Promise.all(
    headers.map(async (header): Promise<MemoryFileSnapshot | null> => {
      const raw = await readMemoryTopicFile(root, header.filename);
      if (raw === null) {
        return null;
      }
      return {
        filename: header.filename,
        title: header.title,
        description: header.description,
        type: header.type,
        trustTier: header.trustTier ?? 'STATED',
        veracity: header.veracity ?? 'unknown',
        mtimeMs: header.mtimeMs,
        body: bodyOf(raw),
      };
    }),
  );
  return settled.filter((item): item is MemoryFileSnapshot => item !== null);
}

/** 空统计 */
function emptyStats(): MemoryConsolidationStats {
  return {
    rewritten: 0,
    mergedFiles: 0,
    evicted: 0,
    llmCalls: 0,
    llmFailures: 0,
    fallbackUsed: 0,
  };
}

/** 构造写盘条目（保留目标文件可信度分级） */
function toNote(note: MemoryRewriteNote, target: MemoryFileSnapshot) {
  return {
    title: note.title,
    description: note.description,
    type: note.type,
    content: note.content,
    source: 'extraction',
    veracity: target.veracity,
    trustTier: target.trustTier,
  };
}

/**
 * 巩固记忆目录
 *
 * @param input 巩固入参
 * @returns 巩固统计
 */
export async function consolidateMemoryDirectory(
  input: MemoryConsolidationInput,
): Promise<MemoryConsolidationStats> {
  const stats = emptyStats();
  const options = input.options ?? {};
  const snapshots = await readSnapshots(input.root);
  if (snapshots.length === 0) {
    return stats;
  }
  const groups = selectMemoryRewriteGroups(snapshots, {
    maxLines: options.maxLines ?? REWRITE_MAX_LINES,
    maxChars: options.maxChars ?? REWRITE_MAX_CHARS,
    similarity: options.similarity ?? REWRITE_SIMILARITY,
    maxGroups: options.maxGroups ?? REWRITE_MAX_GROUPS,
  });
  for (const group of groups) {
    let note: MemoryRewriteNote | null = null;
    if (input.generate) {
      stats.llmCalls += 1;
      try {
        const text = await input.generate({
          ...buildMemoryRewritePrompt(group, options),
          maxOutputTokens: REWRITE_MAX_OUTPUT_TOKENS,
          temperature: 0,
        });
        note = parseMemoryRewriteResponse(text);
        if (!note) {
          stats.llmFailures += 1;
        }
      } catch {
        stats.llmFailures += 1;
      }
    }
    if (!note) {
      note = buildFallbackMemoryNote(group, options);
      stats.fallbackUsed += 1;
    }
    const capped = capMemoryRewriteNote(note, options);
    const written = await writeMemoryTopicFile(
      input.root,
      group.target.filename,
      toNote(capped, group.target),
    );
    if (!written) {
      continue;
    }
    stats.rewritten += 1;
    const absorbed = group.members
      .filter((member) => member.filename !== group.target.filename)
      .map((member) => member.filename);
    if (absorbed.length > 0) {
      stats.mergedFiles += await forgetMemoryFiles(
        path.join(input.root, MEMORY_DIR),
        absorbed,
      );
    }
  }
  const refreshed = await readSnapshots(input.root);
  const evicted = planMemoryEviction(
    refreshed.map((file) => ({
      filename: file.filename,
      mtimeMs: file.mtimeMs,
      trustTier: file.trustTier,
      veracity: file.veracity,
    })),
    {
      limit: options.maxFiles ?? 200,
      now: input.now ?? Date.now(),
    },
  );
  if (evicted.length > 0) {
    stats.evicted = await forgetMemoryFiles(path.join(input.root, MEMORY_DIR), evicted);
  }
  if (stats.rewritten > 0 || stats.evicted > 0) {
    await rebuildUserProfile(input.root);
  }
  return stats;
}
