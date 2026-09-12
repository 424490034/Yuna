/**
 * findRelevantMemories — 每轮相关性记忆精选（IO 层）
 * 流程：读记忆索引与主题清单 → LLM 精选（≤5，严格 JSON）→ 失败/超时回退启发式打分 →
 * 逐条正文截断（120 行/12KB）→ 组装 Relevant memories 块；任何失败静默返回空数组
 */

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
  scoreMemoryCandidate,
  buildRelevantMemoryBlock,
  type RelevantMemoryEntry,
} from './relevantMemoryCore';

/** 每轮精选记忆条数上限 */
const RELEVANT_MEMORY_TOP_K = 5;

/** LLM 精选超时（毫秒；超时回退启发式） */
const LLM_SELECT_TIMEOUT_MS = 8_000;

/** 精选入参 */
export type FindRelevantMemoriesInput = {
  workspaceRoot: string;
  query: string;
  config: AIAssistantRuntimeConfig;
};

/** 带超时的 LLM 文件名精选（返回 null 表示失败/超时） */
async function selectByLlm(
  input: FindRelevantMemoriesInput,
  candidates: Array<{ filename: string; description: string; type: MemoryType }>,
): Promise<string[] | null> {
  try {
    const listText = candidates
      .map((c) => `- ${c.filename} [${c.type}] ${c.description}`)
      .join('\n');
    const result = await generateText({
      model: createLanguageModel(input.config),
      system:
        '你是记忆检索器。根据用户当前查询，从记忆文件清单中选出最相关的文件名（最多 5 个）。\n' +
        '只输出严格 JSON：{"files": ["path/to/file.md", ...]}。没有相关文件时输出 {"files": []}。禁止其他文本。',
      prompt: `【当前查询】\n${input.query.slice(0, 4000)}\n\n【记忆清单】\n${listText}`,
      // info 输出预算对齐 Async findRelevantMemories（256）
      maxOutputTokens: 256,
      // info 检索任务确定性输出（对齐 Async temp 0）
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
    const memoryDir = path.join(input.workspaceRoot, '.yuna', 'memory');
    const headers = await scanMemoryTopicFiles(memoryDir);
    if (headers.length === 0) {
      return [];
    }
    // info 索引存在性门卫（无 MEMORY.md 说明记忆域未初始化；内容本身不参与打分）
    const entrypoint = await readMemoryTopicFile(input.workspaceRoot, MEMORY_ENTRYPOINT_NAME);
    if (!entrypoint) {
      return [];
    }
    const candidates = headers.map((h) => ({
      filename: h.filename,
      description: h.description ?? '',
      type: parseMemoryType(h.type),
      mtimeMs: h.mtimeMs,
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
          }),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, RELEVANT_MEMORY_TOP_K)
        .map((s) => s.filename);
    }
    // info 读取正文（逐条截断）；读取失败的条目跳过
    const entries: RelevantMemoryEntry[] = [];
    for (const filename of selected.slice(0, RELEVANT_MEMORY_TOP_K)) {
      const content = await readMemoryTopicFile(input.workspaceRoot, filename);
      if (content) {
        entries.push({ name: filename, content });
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

/** 组装注入块（透出 relevantMemoryCore 组装器，供 service 一站式调用） */
export async function buildRelevantMemoryContext(
  input: FindRelevantMemoriesInput,
): Promise<string> {
  const entries = await findRelevantMemoriesInDir(input);
  return buildRelevantMemoryBlock(entries);
}
