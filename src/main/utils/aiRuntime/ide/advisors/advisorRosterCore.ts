/**
 * advisorRosterCore — 项目级审查员名册纯核心（无 IO）。
 *
 * 负责解析名册文本、归一字段、去重与告警收集；
 * 文件定位与读取由 Loader 层完成，本模块保持可单测。
 */

import { parse as parseYaml } from 'yaml';

import { normalizeReviewMode, type ReviewMode } from '../chat/reviewPolicyCore';
import {
  normalizeAdvisorSessionScope,
  parseAdvisorScopeDeclaration,
  resolveScopedAdvisorEntries,
  resolveScopedAdvisorEntry,
  type AdvisorScopeContext,
  type AdvisorScopeLevel,
  type AdvisorSessionScope,
} from './advisorScopeCore';

/** 名册声明的自动升级阈值（null=未声明，沿用设置默认） */
export interface AdvisorRosterAutoUpgrade {
  /** 是否启用自动升级 */
  enabled: boolean | null;
  /** 触发升级的最小变更行数 */
  minChangedLines: number | null;
  /** 触发升级的最小变更文件数 */
  minChangedFiles: number | null;
  /** 复杂请求判定的最小字符数 */
  minRequestChars: number | null;
}

/** 名册声明的审查策略（null/空串=未声明，沿用设置默认） */
export interface AdvisorRosterPolicy {
  /** 是否启用自动审查 */
  enabled: boolean | null;
  /** 审查节奏 */
  reviewMode: ReviewMode | '';
  /** 自动升级阈值 */
  autoUpgrade: AdvisorRosterAutoUpgrade;
}

/** 空策略（全部未声明） */
export const EMPTY_ROSTER_POLICY: AdvisorRosterPolicy = {
  enabled: null,
  reviewMode: '',
  autoUpgrade: { enabled: null, minChangedLines: null, minChangedFiles: null, minRequestChars: null },
};

/** 单个审查员条目 */
export interface AdvisorRosterEntry {
  /** 唯一名称（匹配时大小写不敏感） */
  name: string;
  /** 指定模型条目 id；空串表示继承审查角色模型 */
  model: string;
  /** 只读工具白名单（小写去重） */
  tools: string[];
  /** 条目级审查节奏；空串表示继承全局策略 */
  reviewMode: ReviewMode | '';
  /** 条目级审查间隔；null 表示继承全局策略 */
  reviewInterval: number | null;
  /** 追加到系统提示的审查指令 */
  instructions: string;
  /** 条目作用域层级；缺省表示未声明（全局回退） */
  scope?: AdvisorScopeLevel;
  /** 条目作用域键集合（工作区路径 / 会话 id / 任务 id） */
  scopeKeys?: string[];
  /** 会话类型作用域；缺省表示主轮与子代理均生效 */
  sessionScope?: AdvisorSessionScope;
  /** 是否把主模型推理纳入审阅证据；false 表示只读证据模式，缺省为 true */
  includeReasoning?: boolean;
}

/** 名册解析结论 */
export interface AdvisorRoster {
  /** 全局追加指令（所有审查员共享） */
  instructions: string;
  /** 审查员条目（按解析顺序，同名后者覆盖前者） */
  advisors: AdvisorRosterEntry[];
  /** 解析告警（非法条目被丢弃的可读原因） */
  warnings: string[];
  /** 名册声明的审查策略 */
  policy: AdvisorRosterPolicy;
}

/** 工具白名单归一：支持数组或逗号串，小写去空白去重 */
export function normalizeAdvisorTools(raw: unknown): string[] {
  const source = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of source) {
    if (typeof item !== 'string') {
      continue;
    }
    const name = item.trim().toLowerCase();
    if (!name || seen.has(name)) {
      continue;
    }
    seen.add(name);
    out.push(name);
  }
  return out;
}

/** 条目级审查间隔归一：仅接受正整数，其余返回 null（继承全局） */
function normalizeRosterInterval(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : Number.NaN;
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

/** 单条原始名册项归一；名称缺失返回 null */
function normalizeRosterEntry(raw: unknown, index: number, warnings: string[]): AdvisorRosterEntry | null {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const name = typeof rec.name === 'string' ? rec.name.trim() : '';
  if (!name) {
    warnings.push(`第 ${index + 1} 项缺少 name，已丢弃`);
    return null;
  }
  const entry: AdvisorRosterEntry = {
    name,
    model: typeof rec.model === 'string' ? rec.model.trim() : '',
    tools: normalizeAdvisorTools(rec.tools),
    reviewMode: rec.reviewMode === 'turn' || rec.reviewMode === 'agent-end' ? normalizeReviewMode(rec.reviewMode) : '',
    reviewInterval: normalizeRosterInterval(rec.reviewInterval),
    instructions: typeof rec.instructions === 'string' ? rec.instructions.trim() : '',
  };
  // info 作用域为可选字段：未声明时不写入，保持既有条目字段形状
  // info 会话类型兼容名册 scope 字段的 main/subagent 值，显式 sessionScope 优先
  const scopeAsSession =
    rec.scope === 'main' || rec.scope === 'subagent' ? normalizeAdvisorSessionScope(rec.scope) : null;
  const sessionScope = normalizeAdvisorSessionScope(rec.sessionScope) ?? scopeAsSession;
  if (sessionScope) {
    entry.sessionScope = sessionScope;
  }
  const locationLevel = scopeAsSession ? undefined : rec.scope;
  const scope = parseAdvisorScopeDeclaration(locationLevel, rec.scopeKeys);
  if (scope) {
    entry.scope = scope.level;
    entry.scopeKeys = scope.keys;
  }
  // info includeReasoning 仅接受布尔值，缺省保持未声明（默认包含推理）
  if (typeof rec.includeReasoning === 'boolean') {
    entry.includeReasoning = rec.includeReasoning;
  }
  return entry;
}

/**
 * 名册条目身份键：名称 + 作用域。
 * 同名但作用域不同的条目并存，交给作用域优先级收敛；同作用域同名后者覆盖。
 */
export function advisorRosterEntryKey(entry: AdvisorRosterEntry): string {
  const level = entry.scope && entry.scope !== 'global' ? entry.scope : 'global';
  const keys = level === 'global' ? [] : (entry.scopeKeys ?? []);
  const sessionScope = entry.sessionScope ?? 'all';
  return [entry.name.trim().toLowerCase(), sessionScope, level, ...keys].join('::');
}

/** 解析名册策略声明（缺失字段保持 null/空串） */
function parseRosterPolicy(rec: Record<string, unknown>): AdvisorRosterPolicy {
  const auto = rec.autoUpgrade && typeof rec.autoUpgrade === 'object'
    ? (rec.autoUpgrade as Record<string, unknown>)
    : {};
  const toBool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
  const toPositive = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
  return {
    enabled: toBool(rec.enabled),
    reviewMode: rec.reviewMode === 'turn' || rec.reviewMode === 'agent-end' ? normalizeReviewMode(rec.reviewMode) : '',
    autoUpgrade: {
      enabled: toBool(auto.enabled),
      minChangedLines: toPositive(auto.minChangedLines),
      minChangedFiles: toPositive(auto.minChangedFiles),
      minRequestChars: toPositive(auto.minRequestChars),
    },
  };
}

/**
 * 解析审查员名册文本。
 * - 空文本返回空名册；
 * - YAML 解析失败返回空名册并记录告警；
 * - 同名条目后者覆盖前者（便于分层文件叶级覆盖）。
 */
export function parseAdvisorRoster(text: string): AdvisorRoster {
  const source = (text ?? '').trim();
  if (!source) {
    return { instructions: '', advisors: [], warnings: [], policy: EMPTY_ROSTER_POLICY };
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(source);
  } catch (error) {
    return {
      instructions: '',
      advisors: [],
      warnings: [`名册解析失败：${error instanceof Error ? error.message : String(error)}`],
      policy: EMPTY_ROSTER_POLICY,
    };
  }
  const rec = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const warnings: string[] = [];
  const instructions = typeof rec.instructions === 'string' ? rec.instructions.trim() : '';
  const rawAdvisors = Array.isArray(rec.advisors) ? rec.advisors : [];
  if (rec.advisors !== undefined && !Array.isArray(rec.advisors)) {
    warnings.push('advisors 必须为数组，已忽略');
  }
  const byIdentity = new Map<string, AdvisorRosterEntry>();
  rawAdvisors.forEach((item, index) => {
    const entry = normalizeRosterEntry(item, index, warnings);
    if (entry) {
      byIdentity.set(advisorRosterEntryKey(entry), entry);
    }
  });
  return { instructions, advisors: [...byIdentity.values()], warnings, policy: parseRosterPolicy(rec) };
}

/**
 * 按名称匹配审查员条目（大小写与空白归一；未命中返回 null）。
 * 传入作用域上下文时按作用域优先级收敛同名条目。
 */
export function matchAdvisorRosterEntry(
  roster: AdvisorRoster,
  name: string,
  context?: AdvisorScopeContext,
): AdvisorRosterEntry | null {
  const normalized = (name ?? '').trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (context) {
    return resolveScopedAdvisorEntry(roster.advisors, normalized, context);
  }
  return roster.advisors.find((entry) => entry.name.toLowerCase() === normalized) ?? null;
}

/** 解析当前上下文生效的审查员条目（按作用域优先级；未命中返回 null） */
export function resolveRosterAdvisorEntry(
  roster: AdvisorRoster,
  name: string,
  context: AdvisorScopeContext,
): AdvisorRosterEntry | null {
  return resolveScopedAdvisorEntry(roster.advisors, name, context);
}

/** 解析当前上下文全部生效的审查员条目（过滤不适用项、同名按优先级收敛） */
export function resolveRosterAdvisorEntries(
  roster: AdvisorRoster,
  context: AdvisorScopeContext,
): AdvisorRosterEntry[] {
  return resolveScopedAdvisorEntries(roster.advisors, context);
}
