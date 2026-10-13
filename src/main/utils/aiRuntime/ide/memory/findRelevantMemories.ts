/**
 * findRelevantMemories — 每轮相关性记忆精选（IO 层）
 * 流程：读记忆索引与主题清单 → LLM 精选（≤5，严格 JSON）→ 失败/超时回退启发式打分 →
 * 逐条正文截断（120 行/12KB）→ 组装 Relevant memories 块；任何失败静默返回空数组
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { generateText } from 'ai';

import { aiLogger } from '../../../logger';
import { createLanguageModel } from '../../core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import {
  scanMemoryTopicFiles,
  readMemoryTopicFile,
  MEMORY_ENTRYPOINT_NAME,
} from './memdir';
import { parseMemoryType, type MemoryType } from './memoryTypesCore';
import {
  parseTrustTierFromFrontmatter,
  parseVeracityFromFrontmatter,
} from './memoryTrustCore';
import {
  scoreMemoryCandidate,
  buildRelevantMemoryBlock,
  truncateMemoryBody,
  type RelevantMemoryEntry,
} from './relevantMemoryCore';
import {
  applyRecallTokenBudget,
  DEFAULT_RECALL_TOKEN_BUDGET,
  estimateMemoryEntryTokens,
} from './recallBudgetCore';

/** 每轮精选记忆条数上限 */
const RELEVANT_MEMORY_TOP_K = 5;

/** LLM 精选超时（毫秒；超时回退启发式） */
const LLM_SELECT_TIMEOUT_MS = 8_000;

/** 精选入参 */
export type FindRelevantMemoriesInput = {
  workspaceRoot: string;
  query: string;
  config: AIAssistantRuntimeConfig;
  /** 记忆目录覆盖（子代理记忆域精选用；缺省为工作区 .yuna/memory） */
  memoryDirOverride?: string;
};

/** 从指定记忆目录读取主题文件（路径逃逸校验；override 目录数据源） */
async function readTopicFileFromDir(
  dir: string,
  filename: string,
): Promise<string | null> {
  const normalized = filename.replace(/\\/g, '/');
  if (normalized.includes('..')) {
    return null;
  }
  const target = path.resolve(dir, normalized);
  const dirWithSep = dir.endsWith(path.sep) ? dir : dir + path.sep;
  if (target !== dir && !target.startsWith(dirWithSep)) {
    return null;
  }
  try {
    return await fs.readFile(target, 'utf-8');
  } catch {
    return null;
  }
}

/** 带超时的 LLM 文件名精选（返回 null 表示失败/超时；显式空选返回 []） */
async function selectByLlm(
  input: FindRelevantMemoriesInput,
  candidates: Array<{
    filename: string;
    description: string;
    type: MemoryType;
    title?: string | null;
    mtimeMs: number;
  }>,
): Promise<string[] | null> {
  try {
    // info 清单行：[type] filename [title] (ISO时间): description
    const listText = candidates
      .map((c) => {
        const ts = new Date(c.mtimeMs).toISOString();
        const display = c.title ? `${c.filename} [${c.title}]` : c.filename;
        return c.description
          ? `- [${c.type}] ${display} (${ts}): ${c.description}`
          : `- [${c.type}] ${display} (${ts})`;
      })
      .join('\n');
    const result = await generateText({
      model: createLanguageModel(input.config),
      // info 系统提示：精确优先/禁止编造文件名/无相关返回空数组
      system:
        "You are selecting memory files that will be useful to an agent handling the user's current request.\n" +
        'Rules: select at most 5 files; only choose files that are clearly useful right now; ' +
        'prefer precision over recall; if nothing looks clearly useful, return an empty array; ' +
        'do not invent filenames that are not in the manifest.\n' +
        '只输出严格 JSON：{"files": ["path/to/file.md", ...]}。禁止其他文本。',
      prompt: `【当前查询】\n${input.query.slice(0, 4000)}\n\n【记忆清单】\n${listText}`,
      // info 输出预算上限 256
      maxOutputTokens: 256,
      // info 检索任务确定性输出（temp 0）
      temperature: 0,
      abortSignal: AbortSignal.timeout(LLM_SELECT_TIMEOUT_MS),
    });
    const match = /\{[\s\S]*\}/.exec(result.text);
    if (!match) {
      return null;
    }
    const parsed = JSON.parse(match[0]) as { files?: unknown };
    if (!Array.isArray(parsed.files)) {
      return null;
    }
    return parsed.files.filter(
      (f): f is string => typeof f === 'string' && f.length > 0,
    );
  } catch {
    return null;
  }
}

/**
 * 检索与当前查询相关的记忆条目（≤5 条正文；索引为空/失败时返回空数组）
 */
export async function findRelevantMemoriesInDir(
  input: FindRelevantMemoriesInput,
): Promise<RelevantMemoryEntry[]> {
  try {
    const memoryDir =
      input.memoryDirOverride ?? path.join(input.workspaceRoot, '.yuna', 'memory');
    const headers = await scanMemoryTopicFiles(memoryDir);
    if (headers.length === 0) {
      return [];
    }
    // info 索引存在性门卫（无 MEMORY.md 说明记忆域未初始化；内容本身不参与打分）
    const readFileFrom = (filename: string): Promise<string | null> =>
      input.memoryDirOverride
        ? readTopicFileFromDir(memoryDir, filename)
        : readMemoryTopicFile(input.workspaceRoot, filename);
    const entrypoint = await readFileFrom(MEMORY_ENTRYPOINT_NAME);
    if (!entrypoint) {
      return [];
    }
    const candidates = headers.map((h) => ({
      filename: h.filename,
      description: h.description ?? '',
      type: parseMemoryType(h.type),
      title: h.title,
      mtimeMs: h.mtimeMs,
      // info 写入可信度分级随 frontmatter 透传评分（低信度降权/淘汰）
      trustTier: parseTrustTierFromFrontmatter(h.trustTier),
      veracity: parseVeracityFromFrontmatter(h.veracity),
    }));
    // info LLM 精选（超时/失败 → 启发式兜底）
    let selected: string[] = [];
    const llmFiles = await selectByLlm(input, candidates);
    if (llmFiles && llmFiles.length > 0) {
      const known = new Set(candidates.map((c) => c.filename));
      selected = llmFiles.filter((f) => known.has(f));
    }
    if (selected.length === 0) {
      const ageDays = (mtime: number): number =>
        Math.max(0, (Date.now() - mtime) / 86_400_000);
      // info query 分词（供描述关键词重合计数；与打分函数内分词口径一致）
      const queryTokens = input.query
        .toLowerCase()
        .split(/[^\w\u4e00-\u9fa5]+/)
        .filter((t) => t.length > 1);
      selected = candidates
        .map((c) => ({
          filename: c.filename,
          score: scoreMemoryCandidate({
            query: input.query,
            name: c.filename,
            type: c.type,
            ageDays: ageDays(c.mtimeMs),
            keywordHits: queryTokens.filter((t) =>
              c.description.toLowerCase().includes(t),
            ).length,
            trustTier: c.trustTier,
            veracity: c.veracity,
          }),
        }))
        // info 门卫：无关键词重合（仅类型保底分）不强制注入（precision over recall）
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score || a.filename.localeCompare(b.filename))
        .slice(0, RELEVANT_MEMORY_TOP_K)
        .map((s) => s.filename);
    }
    // info 读取正文（逐条截断）；读取失败的条目跳过；条目附 mtime 供注入块展示更新时间
    const mtimeByName = new Map(candidates.map((c) => [c.filename, c.mtimeMs]));
    const entries: RelevantMemoryEntry[] = [];
    for (const filename of selected.slice(0, RELEVANT_MEMORY_TOP_K)) {
      const content = await readFileFrom(filename);
      if (content) {
        entries.push({ name: filename, content, relPath: filename });
      }
    }
    for (const entry of entries) {
      const mtimeMs = mtimeByName.get(entry.name);
      if (mtimeMs !== undefined) {
        entry.mtimeMs = mtimeMs;
      }
    }
    return entries;
  } catch (err) {
    aiLogger.warn(
      `[ide-agent] 相关性记忆检索失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return [];
  }
}

/** 组装注入块入参 */
export type BuildRelevantMemoryContextInput = FindRelevantMemoriesInput & {
  /** 注入块标签（子代理记忆域区分） */
  label?: string;
  /** 召回 token 预算（按序累计，超预算丢尾；缺省 4000） */
  tokenBudget?: number;
};

/**
 * 组装注入块（透出 relevantMemoryCore 组装器，供 service 一站式调用）
 * 先按 token 预算丢尾，再组装注入块：预算内保持高分条目，避免挤占上下文
 */
export async function buildRelevantMemoryContext(
  input: BuildRelevantMemoryContextInput,
): Promise<string> {
  const entries = await findRelevantMemoriesInDir(input);
  const { kept } = applyRecallTokenBudget(
    entries,
    input.tokenBudget ?? DEFAULT_RECALL_TOKEN_BUDGET,
    (entry, index) =>
      estimateMemoryEntryTokens(entry, index, truncateMemoryBody(entry.content)),
  );
  if (kept.length === 0) {
    return '';
  }
  return buildRelevantMemoryBlock(
    kept,
    Number.POSITIVE_INFINITY,
    input.label ?? 'Relevant memories',
  );
}
