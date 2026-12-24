/**
 * RAG 设置存储：`<配置目录>/rag/rag.json`。
 */
import path from 'node:path';
import type { RagSettings } from '../../../shared/localLlm/rag';
import {
  DEFAULT_RAG_SETTINGS,
  RAG_BUDGET_MAX,
  RAG_BUDGET_MIN,
  RAG_TOPK_MAX,
} from '../../../shared/localLlm/rag';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 规范化 RAG 设置
export function normalizeRagSettings(raw: unknown): RagSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const clampInt = (value: unknown, fallback: number, lo: number, hi: number): number => {
    const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
    return Math.min(hi, Math.max(lo, n));
  };
  return {
    embeddingModelId:
      typeof r.embeddingModelId === 'string' && r.embeddingModelId.trim()
        ? r.embeddingModelId.trim()
        : null,
    gpuLayers: clampInt(r.gpuLayers, DEFAULT_RAG_SETTINGS.gpuLayers, 0, 999),
    topK: clampInt(r.topK, DEFAULT_RAG_SETTINGS.topK, 1, RAG_TOPK_MAX),
    budgetTokens: clampInt(r.budgetTokens, DEFAULT_RAG_SETTINGS.budgetTokens, RAG_BUDGET_MIN, RAG_BUDGET_MAX),
    allowCloud: r.allowCloud === true,
  };
}

// 读取 RAG 设置
export async function readRagSettings(dir: string): Promise<RagSettings> {
  const raw = await readJson<unknown>(path.join(dir, 'rag.json'), null);
  return normalizeRagSettings(raw);
}

// 保存 RAG 设置
export async function writeRagSettings(dir: string, settings: RagSettings): Promise<RagSettings> {
  const next = normalizeRagSettings(settings);
  await writeJsonAtomic(path.join(dir, 'rag.json'), next);
  return next;
}
