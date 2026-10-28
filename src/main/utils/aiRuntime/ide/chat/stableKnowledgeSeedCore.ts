/**
 * stableKnowledgeSeedCore — 稳定知识种子（AF1）。
 * 口径：种子集来自工作区项目元数据（package.json）与记忆巩固产物（.yuna/memory 主题文件）；
 * 首启幂等播种（create-only，既有条目永不改写，无新增不落盘），空项目不播种；
 * 注册表落盘 <工作区根>/.yuna/memory/.stable-knowledge/seeds.json（点前缀避开记忆索引扫描）；
 * 后台刷新（refresh）为唯一允许更新既有条目内容的路径，更新条目附 volatile 刷新时间戳。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { MEMORY_DIR, readMemoryTopicFile, scanMemoryTopicFiles, type MemoryHeader } from '../memory/memdir';

/** 稳定知识链路启用开关缺省值（缺省关闭；关闭时全链路空操作，行为与未接入前一致） */
export const STABLE_KNOWLEDGE_ENABLED_DEFAULT = false;

/** 解析启用判定（未显式传入时取缺省开关；后续批次将设置值接到此处） */
export function resolveStableKnowledgeEnabled(enabled?: boolean): boolean {
  return enabled ?? STABLE_KNOWLEDGE_ENABLED_DEFAULT;
}

/** 记忆类种子数量上限（稳定知识应保持小而稳定） */
export const STABLE_KNOWLEDGE_MAX_MEMORY_SEEDS = 16;

/** 单条种子正文长度上限（字符） */
export const STABLE_KNOWLEDGE_SEED_CONTENT_MAX_CHARS = 1200;

/** 注册表目录名（点前缀避开记忆索引扫描） */
const REGISTRY_DIR_NAME = '.stable-knowledge';

/** 注册表文件名 */
const REGISTRY_FILE_NAME = 'seeds.json';

/** 注册表结构版本 */
const REGISTRY_VERSION = 1;

/** 稳定知识种子 */
export interface StableKnowledgeSeed {
  /** 稳定 id（跨会话一致，幂等判重键） */
  id: string;
  /** 展示名（渲染为块内标题） */
  name: string;
  /** 一句话说明（渲染为标题下说明行） */
  description?: string;
  /** 来源（project 元数据 / memory 巩固产物） */
  source: 'project' | 'memory';
  /** 稳定正文（渲染进块） */
  content: string;
  /** 首次播种时间（volatile，渲染时剥离） */
  seededAt?: string;
  /** 最近刷新时间（volatile，渲染时剥离） */
  updatedAt?: string;
}

/** 注册表落盘结构 */
interface StableKnowledgeRegistry {
  /** 结构版本 */
  version: number;
  /** 种子条目 */
  seeds: StableKnowledgeSeed[];
}

/** 种子操作选项（启用判定 + 时间源） */
export interface StableKnowledgeSeedOperationOptions {
  /** 启用判定（缺省取内部开关） */
  enabled?: boolean;
  /** 当前时间（毫秒；缺省 Date.now） */
  now?: number;
}

/** 播种/刷新落盘结果（播种侧 updated 恒为 0） */
export interface StableKnowledgeSeedWriteResult {
  /** 内容被更新的既有条数（播种恒为 0） */
  updated: number;
  /** 本次新增条数 */
  added: number;
  /** 注册表现有条数 */
  total: number;
  /** 是否发生落盘 */
  wrote: boolean;
}

/** 注册表路径 */
export function stableKnowledgeRegistryPath(root: string): string {
  return path.join(root, MEMORY_DIR, REGISTRY_DIR_NAME, REGISTRY_FILE_NAME);
}

/** 记忆主题类型 → 稳定度优先级（越小越优先） */
const TYPE_PRIORITY: Record<string, number> = { project: 0, user: 1, feedback: 2, reference: 3 };

/** 记忆主题稳定度排序（类型优先级 → 文件名码元序；与 mtime 无关保证确定性） */
function compareMemorySeedCandidates(left: MemoryHeader, right: MemoryHeader): number {
  const delta = (TYPE_PRIORITY[left.type ?? ''] ?? 4) - (TYPE_PRIORITY[right.type ?? ''] ?? 4);
  if (delta !== 0) return delta;
  if (left.filename < right.filename) return -1;
  if (left.filename > right.filename) return 1;
  return 0;
}

/** 取非空字符串字段 */
function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** 由 package.json 派生项目概览种子（缺失/损坏/字段全空时返回 null） */
async function deriveProjectOverviewSeed(root: string): Promise<StableKnowledgeSeed | null> {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf-8')) as Record<string, unknown>;
  } catch {
    return null;
  }
  const name = asNonEmptyString(parsed.name);
  const version = asNonEmptyString(parsed.version);
  const description = asNonEmptyString(parsed.description);
  if (!name && !description) return null;
  const lines: string[] = [];
  if (name) lines.push(`项目名：${name}`);
  if (version) lines.push(`版本：${version}`);
  if (description) lines.push(`描述：${description}`);
  return {
    id: 'project-overview',
    name: '项目概览',
    ...(description ? { description } : { description: '项目元数据概览' }),
    source: 'project',
    content: lines.join('\n'),
  };
}

/** 由记忆巩固产物派生主题种子（确定性排序 + 数量/长度上限；扫描失败静默为空） */
async function deriveMemoryTopicSeeds(root: string): Promise<StableKnowledgeSeed[]> {
  let headers: MemoryHeader[] = [];
  try {
    headers = await scanMemoryTopicFiles(path.join(root, MEMORY_DIR));
  } catch {
    return [];
  }
  const selected = [...headers].sort(compareMemorySeedCandidates).slice(0, STABLE_KNOWLEDGE_MAX_MEMORY_SEEDS);
  const seeds: StableKnowledgeSeed[] = [];
  for (const header of selected) {
    const raw = await readMemoryTopicFile(root, header.filename);
    if (raw === null) continue;
    // info 剥离 frontmatter 取正文并按上限截断
    const body = (/^---[\s\S]*?\n---\n\n?([\s\S]*)$/.exec(raw)?.[1] ?? raw).trim();
    const content = body.length <= STABLE_KNOWLEDGE_SEED_CONTENT_MAX_CHARS
      ? body
      : `${body.slice(0, STABLE_KNOWLEDGE_SEED_CONTENT_MAX_CHARS - 1)}…`;
    if (!content) continue;
    const id = `memory-${header.filename.replace(/\.md$/i, '').replace(/[\\/]+/g, '-')}`;
    seeds.push({
      id,
      name: header.title?.trim() || id,
      ...(header.description ? { description: header.description } : {}),
      source: 'memory',
      content,
    });
  }
  return seeds;
}

/** 派生种子候选集（项目元数据 + 记忆巩固产物；两类均缺失时为空集） */
export async function deriveStableKnowledgeSeedCandidates(root: string): Promise<StableKnowledgeSeed[]> {
  const projectSeed = await deriveProjectOverviewSeed(root);
  return [...(projectSeed ? [projectSeed] : []), ...(await deriveMemoryTopicSeeds(root))];
}

/** 读取注册表（缺失/损坏按空注册表处理，播种侧自愈重建） */
async function readStableKnowledgeRegistry(root: string): Promise<StableKnowledgeRegistry> {
  try {
    const parsed = JSON.parse(await fs.readFile(stableKnowledgeRegistryPath(root), 'utf-8')) as Partial<StableKnowledgeRegistry>;
    return Array.isArray(parsed.seeds) ? { version: REGISTRY_VERSION, seeds: parsed.seeds } : { version: REGISTRY_VERSION, seeds: [] };
  } catch {
    return { version: REGISTRY_VERSION, seeds: [] };
  }
}

/** 原子写入注册表（临时文件 + rename，写入中断不留半写文件） */
async function writeStableKnowledgeRegistry(root: string, registry: StableKnowledgeRegistry): Promise<void> {
  const targetPath = stableKnowledgeRegistryPath(root);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await fs.writeFile(tmpPath, JSON.stringify(registry, null, 2), 'utf-8');
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

/** 首启幂等播种（create-only）：仅补齐缺失 id，无新增不落盘，空项目不播种 */
export async function ensureStableKnowledgeSeeds(root: string, options?: StableKnowledgeSeedOperationOptions): Promise<StableKnowledgeSeedWriteResult> {
  if (!resolveStableKnowledgeEnabled(options?.enabled)) {
    return { updated: 0, added: 0, total: 0, wrote: false };
  }
  const candidates = await deriveStableKnowledgeSeedCandidates(root);
  if (candidates.length === 0) {
    return { updated: 0, added: 0, total: 0, wrote: false };
  }
  const registry = await readStableKnowledgeRegistry(root);
  const existingIds = new Set(registry.seeds.map((seed) => seed.id));
  const timestamp = new Date(options?.now ?? Date.now()).toISOString();
  const additions = candidates.filter((candidate) => !existingIds.has(candidate.id)).map((candidate) => ({ ...candidate, seededAt: timestamp }));
  if (additions.length === 0) {
    return { updated: 0, added: 0, total: registry.seeds.length, wrote: false };
  }
  const next = { version: REGISTRY_VERSION, seeds: [...registry.seeds, ...additions] };
  await writeStableKnowledgeRegistry(root, next);
  return { updated: 0, added: additions.length, total: next.seeds.length, wrote: true };
}

/** 后台刷新（唯一可更新既有条目内容的路径）：更新既有 + 补齐新增，无变化不落盘 */
export async function refreshStableKnowledgeSeeds(root: string, options?: StableKnowledgeSeedOperationOptions): Promise<StableKnowledgeSeedWriteResult> {
  if (!resolveStableKnowledgeEnabled(options?.enabled)) {
    return { updated: 0, added: 0, total: 0, wrote: false };
  }
  const candidateById = new Map((await deriveStableKnowledgeSeedCandidates(root)).map((candidate) => [candidate.id, candidate]));
  const registry = await readStableKnowledgeRegistry(root);
  const timestamp = new Date(options?.now ?? Date.now()).toISOString();
  let updated = 0;
  const keptSeeds = registry.seeds.map((seed) => {
    const candidate = candidateById.get(seed.id);
    if (!candidate) return seed;
    candidateById.delete(seed.id);
    if (seed.name === candidate.name && seed.description === candidate.description && seed.content === candidate.content) {
      return seed;
    }
    updated += 1;
    return { ...seed, name: candidate.name, ...(candidate.description ? { description: candidate.description } : {}), content: candidate.content, updatedAt: timestamp };
  });
  const additions = [...candidateById.values()].map((candidate) => ({ ...candidate, seededAt: timestamp }));
  if (updated === 0 && additions.length === 0) {
    return { updated: 0, added: 0, total: registry.seeds.length, wrote: false };
  }
  const next = { version: REGISTRY_VERSION, seeds: [...keptSeeds, ...additions] };
  await writeStableKnowledgeRegistry(root, next);
  return { updated, added: additions.length, total: next.seeds.length, wrote: true };
}

/** 读取全部稳定知识种子（注册表缺失时为空集） */
export async function loadStableKnowledgeSeeds(root: string): Promise<StableKnowledgeSeed[]> {
  return (await readStableKnowledgeRegistry(root)).seeds;
}
