/**
 * 记忆 LLM 重写服务：扫描记忆目录、调用 LLM 重写、失败降级、上限淘汰并持久化
 *
 * 真实链路：抽取写入后按需触发；LLM 输出经校验覆盖目标文件并删除被归并文件，
 * 模型不可用时走确定性合并，任何情况下都不阻断会话主链路。
 * 注入有界重试设置时，单组重写按指数退避重试，预算跨组共享固定总额，
 * 耗尽后直达确定性降级；重试观测整轮只输出一条汇总日志。
 */

import path from 'node:path';
import { aiLogger } from '../../../logger';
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
  createMemoryRetryBudget,
  formatMemoryRetrySummary,
  runWithMemoryRetry,
  type MemoryBoundedRetrySettings,
} from './memoryRetryCore';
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
  /** 有界重试设置（后台链路注入；缺省保持单次尝试语义） */
  retry?: MemoryBoundedRetrySettings;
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
  // info 重试观测累加（整轮一条汇总日志，防逐组刷屏）
  const retryNotes: string[] = [];
  for (const group of groups) {
    let note: MemoryRewriteNote | null = null;
    if (input.generate) {
      const generate = input.generate;
      // info 有界重试：指数退避可中止；注入 retry 时缺省标准额度，未注入时按单次预算保持既有语义
      const outcome = await runWithMemoryRetry({
        budget: input.retry
          ? (input.retry.budget ?? createMemoryRetryBudget())
          : createMemoryRetryBudget(1),
        attempt: () =>
          generate({
            ...buildMemoryRewritePrompt(group, options),
            maxOutputTokens: REWRITE_MAX_OUTPUT_TOKENS,
            temperature: 0,
          }),
        ...(input.retry?.signal ? { signal: input.retry.signal } : {}),
        ...(input.retry?.baseDelayMs !== undefined ? { baseDelayMs: input.retry.baseDelayMs } : {}),
        ...(input.retry?.sleep ? { sleep: input.retry.sleep } : {}),
      });
      // info 预算归零后进入的组零尝试：不计 LLM 调用与失败（直达确定性降级）
      if (outcome.attempts > 0) {
        stats.llmCalls += 1;
        const text = outcome.ok ? outcome.value : null;
        note = typeof text === 'string' ? parseMemoryRewriteResponse(text) : null;
        if (!note) {
          stats.llmFailures += 1;
        }
      }
      // info 仅真实重试（>1 次）与预算饿死（0 次）进汇总：单次失败沿用既有统计口径
      if (outcome.attempts !== 1) {
        retryNotes.push(formatMemoryRetrySummary(group.target.filename, outcome));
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
  // info 重试汇总单条落日志（含次数/原因/最后错误；无重试不输出）
  if (retryNotes.length > 0) {
    aiLogger.info(`[ide-agent] 记忆巩固重试汇总: ${retryNotes.join('; ')}`);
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
