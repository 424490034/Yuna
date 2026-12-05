/**
 * findRelevantMemories — 每轮相关性记忆精选（IO 层）
 * 流程：读记忆索引与主题清单 → 精选编排（LLM 优先 + 熔断，失败/超时/无配置回退启发式打分）→
 * 逐条正文截断（120 行/12KB）→ 组装 Relevant memories 块；任何失败静默返回空数组
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { generateText } from 'ai';

import { aiLogger } from '../../../logger';
import { createLanguageModel } from '../../core/modelFactory';
import { buildOneshotModelConfig } from '../../core/oneshotCacheRetentionCore';
import { isRetryableOneshotError, runOneshotRetry } from '../../core/oneshotRetryCore';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import {
  scanMemoryTopicFiles,
  readMemoryTopicFile,
  MEMORY_ENTRYPOINT_NAME,
} from './memdir';
import { parseMemoryType } from './memoryTypesCore';
import {
  parseTrustTierFromFrontmatter,
  parseVeracityFromFrontmatter,
} from './memoryTrustCore';
import {
  buildRelevantMemoryBlock,
  truncateMemoryBody,
  type RelevantMemoryEntry,
} from './relevantMemoryCore';
import {
  createRecallLlmBreaker,
  decideRecallSelection,
  selectHeuristically,
  type RecallCandidate,
} from './recallSelectCore';
import {
  applyRecallTokenBudget,
  DEFAULT_RECALL_TOKEN_BUDGET,
  estimateMemoryEntryTokens,
} from './recallBudgetCore';
import {
  mergeRecallUsage,
  parseRecallStats,
  RECALL_STATS_FILENAME,
  type RecallStatsFile,
} from './recallStatsCore';
import { applyMemoryRecallGate } from './memoryRecallGate';
import { RecallFailureGate } from './recallGateCore';
import {
  formatRecallErrorText,
  RecallFailureNoticeGate,
} from './recallFailureNoticeCore';
// info 记忆文本凭据脱敏闸（召回出站过闸：旧条目无凭据原文时无损透传）
import { redactMemoryCandidateText } from '../chat/memoryExtractionCore';

/** 每轮精选记忆条数上限 */
const RELEVANT_MEMORY_TOP_K = 5;

/** LLM 精选超时（毫秒；超时回退启发式） */
const LLM_SELECT_TIMEOUT_MS = 8_000;

/** LLM 精选熔断冷却时长（毫秒；失败后该记忆域+模型直接走启发式，防反复付超时等待） */
const LLM_SELECT_BREAKER_COOLDOWN_MS = 60_000;

/** 模块级 LLM 精选熔断器（跨轮/跨线程共享；键为记忆域+模型） */
const recallLlmBreaker = createRecallLlmBreaker(LLM_SELECT_BREAKER_COOLDOWN_MS);

/**
 * 模块级召回失败暂停闸：召回失败一次后冷却期内直接跳过，
 * 避免每轮重复等待同一个失败；冷却结束后再重试。
 */
export const relevantMemoryFailureGate = new RecallFailureGate();

/**
 * 模块级召回失败提示去重闸：相同失败在冷却窗口内只提示一次，
 * 连续失败不刷屏；提示文本本身在输出前已完成脱敏与有界截断。
 */
export const relevantMemoryNoticeGate = new RecallFailureNoticeGate();

/** LLM 精选预筛条数：启发式打分 topN 进入 LLM 清单（session 类条目泛滥时防清单淹没 LLM 窗口与请求体） */
const LLM_CANDIDATE_PRESELECT_N = 40;

/** 记忆清单单行 description 截断（字符；防超长描述撑爆选择请求体） */
const MANIFEST_DESCRIPTION_MAX_CHARS = 120;

/** 跨会话选择结果缓存条数上限（LRU） */
const SELECTION_CACHE_MAX = 16;

/** 跨会话选择结果缓存 TTL（毫秒；过期后重新精选，吸收记忆写入与清单变化） */
const SELECTION_CACHE_TTL_MS = 10 * 60_000;

/** 跨会话选择结果缓存（键 = 记忆域+模型+清单指纹+查询指纹；命中即跳过 LLM 精选） */
const selectionCache = new Map<string, { files: string[]; at: number }>();

/** 清单+查询指纹（sha1 前 16 位；跨会话同清单同查询复用选择结果） */
function selectionCacheKey(memoryDir: string, modelId: string, candidates: RecallCandidate[], query: string): string {
  // info 数组+原始值结构：JSON.stringify 天然键序稳定，无需 canonical 序列化
  const manifest = JSON.stringify(candidates.map((c) => [c.filename, c.mtimeMs, c.description]));
  return createHash('sha1')
    .update(`${memoryDir}\u0000${modelId}\u0000${manifest}\u0000${query.slice(0, 4000)}`)
    .digest('hex')
    .slice(0, 16);
}

/** 写入选择缓存（LRU 淘汰最旧） */
function rememberSelection(key: string, files: string[]): void {
  if (selectionCache.has(key)) {
    selectionCache.delete(key);
  }
  selectionCache.set(key, { files, at: Date.now() });
  while (selectionCache.size > SELECTION_CACHE_MAX) {
    const oldest = selectionCache.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    selectionCache.delete(oldest);
  }
}

/** 精选入参 */
export type FindRelevantMemoriesInput = {
  workspaceRoot: string;
  query: string;
  /** 辅助模型配置（缺省走启发式：召回与模型可用性解耦，未配置也可用） */
  config?: AIAssistantRuntimeConfig;
  /** 记忆目录覆盖（子代理记忆域精选用；缺省为工作区 .yuna/memory） */
  memoryDirOverride?: string;
  /** 召回 token 预算（按序累计，超预算丢尾；缺省 4000） */
  tokenBudget?: number;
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
  config: AIAssistantRuntimeConfig,
  query: string,
  candidates: RecallCandidate[],
): Promise<string[] | null> {
  try {
    // info 清单行：[type] filename [title] (ISO时间): description
    // info description 截断防超长描述撑爆选择请求体（实测 session 条目泛滥时清单可达 54KB）
    const listText = candidates
      .map((c) => {
        const ts = new Date(c.mtimeMs).toISOString();
        const display = c.title ? `${c.filename} [${c.title}]` : c.filename;
        const desc =
          c.description.length > MANIFEST_DESCRIPTION_MAX_CHARS
            ? `${c.description.slice(0, MANIFEST_DESCRIPTION_MAX_CHARS)}…`
            : c.description;
        return desc
          ? `- [${c.type}] ${display} (${ts}): ${desc}`
          : `- [${c.type}] ${display} (${ts})`;
      })
      .join('\n');
    // info 文件名精选为幂等一次性调用：瞬态失败重试一次，超时信号按每次尝试重建
    const model = createLanguageModel(buildOneshotModelConfig(config));
    const retried = await runOneshotRetry({
      run: () =>
        generateText({
          // info 记忆精选为一次性调用：支持的 provider 关闭写缓存，降低召回成本
          model,
          // info 系统提示：精确优先/禁止编造文件名/无相关返回空数组
          system:
            "You are selecting memory files that will be useful to an agent handling the user's current request.\n" +
            'Rules: select at most 5 files; only choose files that are clearly useful right now; ' +
            'prefer precision over recall; if nothing looks clearly useful, return an empty array; ' +
            'do not invent filenames that are not in the manifest.\n' +
            '只输出严格 JSON：{"files": ["path/to/file.md", ...]}。禁止其他文本。',
          prompt: `【当前查询】\n${query.slice(0, 4000)}\n\n【记忆清单】\n${listText}`,
          // info 输出预算上限 256
          maxOutputTokens: 256,
          // info 检索任务确定性输出（temp 0）
          temperature: 0,
          abortSignal: AbortSignal.timeout(LLM_SELECT_TIMEOUT_MS),
        }),
      isRetryable: isRetryableOneshotError,
    });
    const result = retried.value;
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

/** 读取召回使用统计侧车（缺失/解析失败回退空侧车） */
async function readRecallStatsFile(memoryDir: string): Promise<RecallStatsFile> {
  try {
    const raw = await fs.readFile(path.join(memoryDir, RECALL_STATS_FILENAME), 'utf-8');
    return parseRecallStats(raw);
  } catch {
    return { version: 1, byFile: {} };
  }
}

/** 写回召回使用统计（读改写；并发写竞态可容忍——统计仅用于打分加权） */
async function recordRecallUsage(memoryDir: string, selected: readonly string[]): Promise<void> {
  const statsFile = path.join(memoryDir, RECALL_STATS_FILENAME);
  let existing: RecallStatsFile | undefined;
  try {
    existing = parseRecallStats(await fs.readFile(statsFile, 'utf-8'));
  } catch {
    existing = undefined;
  }
  const merged = mergeRecallUsage(existing, selected, new Date().toISOString());
  await fs.writeFile(statsFile, JSON.stringify(merged, null, 2), 'utf-8');
}

/**
 * 检索与当前查询相关的记忆条目（≤5 条正文；索引为空/失败时返回空数组）
 */
export async function findRelevantMemoriesInDir(
  input: FindRelevantMemoriesInput,
): Promise<RelevantMemoryEntry[]> {
  // info 失败冷却期：不再调用召回后端，直接零召回（避免每轮重复失败）
  if (relevantMemoryFailureGate.shouldPause()) {
    return [];
  }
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
    const candidates: RecallCandidate[] = headers.map((h) => ({
      filename: h.filename,
      description: h.description ?? '',
      type: parseMemoryType(h.type),
      title: h.title,
      mtimeMs: h.mtimeMs,
      // info 写入可信度分级随 frontmatter 透传评分（低信度降权/淘汰）
      trustTier: parseTrustTierFromFrontmatter(h.trustTier),
      veracity: parseVeracityFromFrontmatter(h.veracity),
    }));
    // info 自进化使用统计透传：召回选中历史反哺打分（被使用的记忆「续命」加权）
    const recallStats = await readRecallStatsFile(memoryDir);
    for (const candidate of candidates) {
      const stat = recallStats.byFile[candidate.filename];
      if (stat) {
        candidate.useCount = stat.uses;
        const lastUsedMs = Date.parse(stat.lastUsedAt);
        if (Number.isFinite(lastUsedMs)) {
          candidate.lastUsedAtMs = lastUsedMs;
        }
      }
    }
    // info 精选编排：先启发式预筛 topN 进 LLM 清单（防 session 条目淹没），LLM 从预筛集精选；
    // info 失败/超时/显式空/无配置 → 启发式兜底；同清单+同查询（TTL 内）直接复用上次选择
    const config = input.config;
    const now = Date.now();
    const cacheKey = selectionCacheKey(memoryDir, config?.modelId ?? '', candidates, input.query);
    const cached = selectionCache.get(cacheKey);
    let selected: string[];
    if (cached && now - cached.at < SELECTION_CACHE_TTL_MS) {
      // info 缓存命中：同清单同查询复用选择结果（省一次 54KB 级 LLM 精选请求）
      selected = cached.files.filter((f) => candidates.some((c) => c.filename === f));
      // info 复用条目可能已被删除：全失效时回退正常精选
      if (selected.length > 0) {
        // info 命中续期：活跃查询保持缓存热度（LRU 语义）
        rememberSelection(cacheKey, selected);
        const cachedEntries: RelevantMemoryEntry[] = [];
        for (const filename of selected.slice(0, RELEVANT_MEMORY_TOP_K)) {
          const content = await readFileFrom(filename);
          if (content) {
            cachedEntries.push({ name: filename, content, relPath: filename });
          }
        }
        const cachedMtime = new Map(candidates.map((c) => [c.filename, c.mtimeMs]));
        for (const entry of cachedEntries) {
          const mtimeMs = cachedMtime.get(entry.name);
          if (mtimeMs !== undefined) {
            entry.mtimeMs = mtimeMs;
          }
        }
        // info 缓存命中也必须过召回门控：可信阈值/条数/token 配额对缓存结果同样生效
        return applyMemoryRecallGate({
          entries: cachedEntries,
          candidates,
          query: input.query,
          maxItems: RELEVANT_MEMORY_TOP_K,
          maxTokens: input.tokenBudget ?? DEFAULT_RECALL_TOKEN_BUDGET,
          now,
        }).entries;
      }
    }
    // info 预筛：启发式 topN（确定性）作为 LLM 候选集；LLM 在小清单上更准且请求体大幅缩小
    const preselected = selectHeuristically(
      candidates,
      input.query,
      Math.min(LLM_CANDIDATE_PRESELECT_N, candidates.length),
      now,
    );
    const preselectedSet = new Set(preselected);
    const llmCandidates = candidates.filter((c) => preselectedSet.has(c.filename));
    const decision = await decideRecallSelection({
      candidates: llmCandidates,
      query: input.query,
      topK: RELEVANT_MEMORY_TOP_K,
      breaker: recallLlmBreaker,
      // info 熔断键：记忆域 + 模型（不同域/模型失败互不影响）
      breakerKey: `${memoryDir}\u0000${config?.modelId ?? ''}`,
      llmSelect: config
        ? (cands) => selectByLlm(config, input.query, cands)
        : null,
      now,
    });
    selected = decision.selected;
    // info LLM 精选成功时写入跨会话缓存（启发式结果不缓存——本就零成本且依赖全量候选）
    if (decision.source === 'llm' && selected.length > 0) {
      rememberSelection(cacheKey, selected);
    }
    // info 自进化反馈写回：本次选中条目 uses+1/lastUsedAt 刷新（fire-and-forget，失败静默）
    if (selected.length > 0) {
      void recordRecallUsage(memoryDir, selected).catch(() => undefined);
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
    // info 召回出站过凭据脱敏闸：正文命中凭据形态转稳定占位，旧条目无凭据原文时无损透传
    for (const entry of entries) {
      entry.content = redactMemoryCandidateText(entry.content);
    }
    // info 真实召回输出统一过门控：低可信过滤 + 相关度排序 + 条数/token 配额
    return applyMemoryRecallGate({
      entries,
      candidates,
      query: input.query,
      maxItems: RELEVANT_MEMORY_TOP_K,
      maxTokens: input.tokenBudget ?? DEFAULT_RECALL_TOKEN_BUDGET,
      now,
    }).entries;
  } catch (err) {
    // info 失败一次即进入冷却：后续轮次直接跳过，不再反复调用召回后端
    relevantMemoryFailureGate.markFailure();
    // info 失败提示统一脱敏 + 有界截断 + 去重：不暴露凭证，连续失败不刷屏
    const detail = formatRecallErrorText(err);
    if (relevantMemoryNoticeGate.shouldNotify(detail)) {
      aiLogger.warn(`[ide-agent] 相关性记忆检索失败: ${detail}`);
    }
    return [];
  }
}

/** 组装注入块入参 */
export type BuildRelevantMemoryContextInput = FindRelevantMemoriesInput & {
  /** 注入块标签（子代理记忆域区分） */
  label?: string;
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
