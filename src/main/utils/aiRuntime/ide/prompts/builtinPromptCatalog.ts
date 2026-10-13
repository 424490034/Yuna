/**
 * builtinPromptCatalog — 内置提示词目录
 *
 * 目录形态：resources/builtin-prompts/<category>/<key>.md，
 * frontmatter（key/title/category/version/description/readonly）+ 正文（默认文本）。
 * 提供扫描注册表与统一解析入口 resolvePromptText（覆盖优先，否则内置默认）。
 * 解析为纯函数（覆盖由调用方注入），资源根定位与 builtinTeamCatalog 同范式。
 */
import { existsSync, readdirSync, readFileSync, statSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import { aiLogger } from '../../../logger';

/** 内置提示词条目摘要（面板列表契约同构） */
export interface BuiltinPromptSummary {
  /** 全局唯一 key（与文件名一致，如 agent.system.base） */
  key: string;
  /** 面板显示名 */
  title: string;
  /** 分类（agent|mode|subagent|memory|plan|delivery|creator） */
  category: string;
  /** 内置版本（内置文本更新时递增，覆盖过期判定依据） */
  version: number;
  /** 一句话用途 */
  description: string;
  /** 是否只读（运行时契约类槽位不开放编辑） */
  readonly: boolean;
}

/** 内置提示词完整定义（含默认文本） */
export interface BuiltinPromptDef extends BuiltinPromptSummary {
  defaultText: string;
}

/** 用户覆盖条目（settings promptCatalog.overrides 值形状） */
export interface PromptOverrideEntry {
  /** 覆盖文本 */
  text: string;
  /** 写入时的内置 version（过期判定依据） */
  baseVersion: number;
  updatedAt: number;
}

/** 覆盖映射（key → 覆盖条目） */
export type PromptOverrideMap = Record<string, PromptOverrideEntry>;

/** 目录扫描结果 */
export interface PromptCatalog {
  /** 条目列表（按 key 排序） */
  prompts: BuiltinPromptDef[];
  /** 扫描错误（目录不可读等；空目录不算错误） */
  error: string | null;
}

/** 解析结果（装配点唯一入口返回形状） */
export interface ResolvedPrompt {
  text: string;
  overridden: boolean;
  /** 覆盖的 baseVersion 与内置当前 version 不一致（内置已更新） */
  stale: boolean;
  version: number;
}

/** 内置目录名（相对 resources 根） */
const BUNDLED_PROMPTS_DIR = join('builtin-prompts');
/** 覆盖文本单条上限（写入端校验一致） */
export const PROMPT_OVERRIDE_MAX_CHARS = 32 * 1024;

/** frontmatter 字段宽松提取（--- 包围的 key: value；值剥离首尾引号） */
function parsePromptFrontmatter(raw: string): { meta: Record<string, string>; body: string } | null {
  if (!raw.startsWith('---')) {
    return null;
  }
  const endMarker = '\n---';
  const end = raw.indexOf(endMarker, 3);
  if (end < 0) {
    return null;
  }
  const rawMeta = raw.slice(3, end).trim();
  const body = raw.slice(end + endMarker.length).replace(/^\r?\n/, '');
  const meta: Record<string, string> = {};
  for (const line of rawMeta.split(/\r?\n/)) {
    const match = /^([a-zA-Z0-9_.-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!match) {
      continue;
    }
    meta[match[1]] = match[2].replace(/^["']|["']$/g, '').trim();
  }
  return { meta, body };
}

/** 资源目录双候选（打包 asar 与开发源码树） */
function resolveResourceRoots(relDir: string): string[] {
  const roots: string[] = [];
  try {
    roots.push(join(process.resourcesPath, 'resources', relDir));
  } catch {
    /* resourcesPath 不可用时跳过 */
  }
  try {
    roots.push(join(app.getAppPath(), 'resources', relDir));
  } catch {
    /* app 未就绪时跳过 */
  }
  return roots;
}

function isExistingDirectory(dirPath: string): boolean {
  try {
    return existsSync(dirPath) && statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

/** 目录候选（第一个存在的目录；都缺失时返回开发树候选便于报错定位） */
function resolvePromptsRoot(): string {
  const candidates = resolveResourceRoots(BUNDLED_PROMPTS_DIR);
  return candidates.find((candidate) => isExistingDirectory(candidate)) ?? candidates[candidates.length - 1];
}

/** 递归枚举 markdown 文件 */
function listMarkdownFiles(root: string, currentDir = root): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      files.push(...listMarkdownFiles(root, join(currentDir, entry.name)));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      files.push(join(currentDir, entry.name));
    }
  }
  return files;
}

/** 单文件 → 条目（frontmatter 缺失/key 缺失/version 非法返回 null 并由调用方告警） */
function parsePromptFile(file: string): BuiltinPromptDef | null {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const parsed = parsePromptFrontmatter(raw);
  if (!parsed) {
    return null;
  }
  const key = parsed.meta.key ?? '';
  const version = Number.parseInt(parsed.meta.version ?? '', 10);
  if (!key || !Number.isFinite(version) || version < 1) {
    return null;
  }
  return {
    key,
    title: parsed.meta.title || key,
    category: parsed.meta.category || 'misc',
    version,
    description: parsed.meta.description ?? '',
    readonly: parsed.meta.readonly === 'true',
    defaultText: parsed.body.trim(),
  };
}

/** 从指定目录扫描内置提示词（扫描结果写入注册表缓存；单测可注入临时目录） */
export function scanBuiltinPromptCatalogFromDir(root: string): PromptCatalog {
  if (!isExistingDirectory(root)) {
    registryCache = { prompts: [], error: null };
    return registryCache;
  }
  const prompts: BuiltinPromptDef[] = [];
  const seen = new Set<string>();
  for (const file of listMarkdownFiles(root)) {
    const parsed = parsePromptFile(file);
    if (!parsed) {
      aiLogger.warn(`[prompt-catalog] 跳过非法提示词文件: ${file}`);
      continue;
    }
    if (seen.has(parsed.key)) {
      aiLogger.warn(`[prompt-catalog] 重复 key 忽略后者: ${parsed.key} (${file})`);
      continue;
    }
    seen.add(parsed.key);
    prompts.push(parsed);
  }
  prompts.sort((a, b) => (a.key < b.key ? -1 : 1));
  registryCache = { prompts, error: null };
  return registryCache;
}

/** 从资源目录扫描（双候选定位） */
export function scanBuiltinPromptCatalog(): PromptCatalog {
  return scanBuiltinPromptCatalogFromDir(resolvePromptsRoot());
}

/** 内存注册表单例（boot 惰性扫描一次） */
let registryCache: PromptCatalog | null = null;
/** 动态注册条目（rescan 时与静态扫描结果合并，避免被覆盖丢失） */
const dynamicPrompts = new Map<string, BuiltinPromptDef>();

function registry(): PromptCatalog {
  if (!registryCache) {
    const catalog = scanBuiltinPromptCatalog();
    aiLogger.info(`[prompt-catalog] 内置提示词注册完成: count=${catalog.prompts.length}`);
  }
  return registryCache as PromptCatalog;
}

/** 重新扫描（面板重试/资产热更新入口；返回最新注册表；动态条目保留） */
export function rescanBuiltinPromptCatalog(): PromptCatalog {
  registryCache = null;
  const catalog = registry();
  if (dynamicPrompts.size > 0) {
    const byKey = new Map(catalog.prompts.map((p) => [p.key, p]));
    for (const [key, def] of dynamicPrompts) {
      byKey.set(key, def);
    }
    registryCache = {
      prompts: [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : 1)),
      error: catalog.error,
    };
  }
  return registryCache as PromptCatalog;
}

/** 列出全部内置提示词条目 */
export function listBuiltinPrompts(): BuiltinPromptSummary[] {
  return registry().prompts.map(({ defaultText: _defaultText, ...summary }) => {
    void _defaultText;
    return summary;
  });
}

/** 按 key 读取内置定义（不存在返回 null） */
export function getBuiltinPrompt(key: string): BuiltinPromptDef | null {
  return registry().prompts.find((p) => p.key === key) ?? null;
}

/**
 * 动态注册提示词条目（运行时来源，如 IDE 工具目录同步）。
 * 幂等：同 key 再次注册时整体替换（defaultText/version 以最新为准）。
 * 动态条目与静态扫描共存：rescan 只重扫静态目录并保留动态条目。
 */
export function registerDynamicPrompts(defs: BuiltinPromptDef[]): void {
  if (defs.length === 0) {
    return;
  }
  for (const def of defs) {
    dynamicPrompts.set(def.key, def);
  }
  const catalog = registry();
  const byKey = new Map(catalog.prompts.map((p) => [p.key, p]));
  for (const [key, def] of dynamicPrompts) {
    byKey.set(key, def);
  }
  registryCache = {
    prompts: [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : 1)),
    error: catalog.error,
  };
}

/**
 * 旧覆盖 key 兼容映射（历史 key 双读；仅键名迁移的向后兼容，不是新命名约定）。
 * 说明：此处保留旧 key 字面量是兼容层的有意例外，集中一处便于档案与清理。
 */
const LEGACY_PROMPT_KEY_ALIASES: Record<string, string> = {
  'agent.omp.core': 'agent.ide.core',
  'tool.ompRead': 'tool.ideRead',
  'tool.ompWrite': 'tool.ideWrite',
  'tool.ompEdit': 'tool.ideEdit',
  'tool.ompGrep': 'tool.ideGrep',
  'tool.ompGlob': 'tool.ideGlob',
  'tool.ompAstGrep': 'tool.ideAstGrep',
  'tool.ompBash': 'tool.ideBash',
};

/**
 * 统一解析入口：覆盖优先，否则内置默认。
 * @param key 提示词 key
 * @param overrides 覆盖映射（调用方从 ide settings 快照注入；缺省视为无覆盖）
 * @returns 解析结果；未知 key 返回 null（装配点按各自 fallback 处理）
 */
export function resolvePromptText(
  key: string,
  overrides?: PromptOverrideMap,
): ResolvedPrompt | null {
  const builtin = getBuiltinPrompt(key);
  if (!builtin) {
    return null;
  }
  // info 新 key 优先，未命中时回退旧 key（历史覆盖不丢失）
  const legacyKey = LEGACY_PROMPT_KEY_ALIASES[key];
  const override =
    overrides && typeof overrides === 'object'
      ? overrides[key] ?? (legacyKey ? overrides[legacyKey] : undefined)
      : undefined;
  const validOverride =
    override &&
    typeof override.text === 'string' &&
    typeof override.baseVersion === 'number'
      ? override
      : undefined;
  if (!validOverride) {
    return { text: builtin.defaultText, overridden: false, stale: false, version: builtin.version };
  }
  return {
    text: validOverride.text,
    overridden: true,
    stale: validOverride.baseVersion !== builtin.version,
    version: builtin.version,
  };
}

/**
 * 目录文本占位符插值（{{varName}} 简单替换；未提供的占位符保留原文，便于发现缺参）
 * @param text 目录文本
 * @param vars 占位符值表
 */
export function interpolatePromptVars(
  text: string,
  vars: Record<string, string>,
): string {
  return text.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (raw, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : raw,
  );
}
