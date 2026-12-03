/**
 * personaCore — 人设注册表、配置与生效解析的纯函数核心。
 *
 * 本模块不做文件 IO，便于单测覆盖归一、匹配与回落逻辑。
 */
import {
  normalizeAgentBehavior,
  type AgentBehavior,
} from '../prompts/agentBehaviorCore';
import type {
  PersonaApplyScopes,
  PersonaCardMode,
  PersonaConfig,
  PersonaInjectionMode,
  PersonaLibraryId,
  PersonaRegistry,
  PersonaSource,
  PersonaSummary,
  WorkspaceMatch,
  WorkspaceTarget,
} from './personaTypes';

/** 默认人设标识 */
export const DEFAULT_PERSONA_ID = 'default';

/** 默认人设展示名 */
export const DEFAULT_PERSONA_NAME = '默认人设';

/** 人设标识合法字符（防路径穿越） */
export const PERSONA_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

/** 人设名称长度上限 */
export const PERSONA_NAME_MAX_CHARS = 80;

/** 工作区匹配值长度上限 */
export const WORKSPACE_TARGET_MAX_CHARS = 500;

/** 合法来源集合 */
const PERSONA_SOURCES: ReadonlySet<PersonaSource> = new Set(['manual', 'card', 'legacy']);

/** 合法开源库集合 */
const PERSONA_LIBRARIES: ReadonlySet<PersonaLibraryId> = new Set([
  'tavern',
  'agent-persona',
  'persona-manager',
]);

/** 合法匹配方式集合 */
const WORKSPACE_MATCHES: ReadonlySet<WorkspaceMatch> = new Set([
  'exact',
  'prefix',
  'contains',
  'regex',
]);

/**
 * 判断人设标识是否合法
 * @param id 候选标识
 * @returns 是否合法
 */
export function isValidPersonaId(id: string): boolean {
  return PERSONA_ID_PATTERN.test(id);
}

/**
 * 生成唯一人设标识
 * @param existing 已存在标识集合
 * @returns 新人设标识
 */
export function createPersonaId(existing: Iterable<string>): string {
  const used = new Set(existing);
  for (;;) {
    const random = Math.random().toString(36).slice(2, 6);
    const candidate = `p_${Date.now().toString(36)}${random}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
}

/**
 * 归一工作区匹配值（统一路径分隔符并小写，Windows 与 POSIX 一致）
 * @param value 原始匹配值
 * @returns 归一后的匹配值
 */
function normalizeMatchValue(value: string): string {
  return value.replace(/\\/g, '/').trim().toLowerCase();
}

/**
 * 归一单条工作区匹配规则
 * @param raw 原始规则
 * @returns 合法规则或 null
 */
export function normalizeWorkspaceTarget(raw: unknown): WorkspaceTarget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const match = record.match;
  if (typeof match !== 'string' || !WORKSPACE_MATCHES.has(match as WorkspaceMatch)) {
    return null;
  }
  const value = typeof record.value === 'string' ? record.value.trim() : '';
  if (!value || value.length > WORKSPACE_TARGET_MAX_CHARS) {
    return null;
  }
  // info 正则规则在归一阶段校验，避免运行期抛错
  if (match === 'regex') {
    try {
      new RegExp(value);
    } catch {
      return null;
    }
  }
  return { match: match as WorkspaceMatch, value };
}

/**
 * 归一工作区匹配规则列表
 * @param raw 原始规则列表
 * @returns 合法规则列表
 */
export function normalizeTargets(raw: unknown): WorkspaceTarget[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const targets: WorkspaceTarget[] = [];
  for (const item of raw) {
    const target = normalizeWorkspaceTarget(item);
    if (target) {
      targets.push(target);
    }
  }
  return targets;
}

/**
 * 归一开源库标识
 * @param value 原始值
 * @returns 合法库标识或 undefined
 */
function normalizeLibraryId(value: unknown): PersonaLibraryId | undefined {
  return typeof value === 'string' && PERSONA_LIBRARIES.has(value as PersonaLibraryId)
    ? (value as PersonaLibraryId)
    : undefined;
}

/**
 * 归一单个人设摘要
 * @param raw 原始条目
 * @param fallbackOrder 缺省排序
 * @param now 当前时间
 * @returns 合法摘要或 null
 */
export function normalizePersonaSummary(
  raw: unknown,
  fallbackOrder: number,
  now = Date.now(),
): PersonaSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === 'string' ? record.id.trim() : '';
  if (!isValidPersonaId(id)) {
    return null;
  }
  const nameRaw = typeof record.name === 'string' ? record.name.trim() : '';
  const name = nameRaw ? nameRaw.slice(0, PERSONA_NAME_MAX_CHARS) : id;
  const source = PERSONA_SOURCES.has(record.source as PersonaSource)
    ? (record.source as PersonaSource)
    : 'manual';
  const order =
    typeof record.order === 'number' && Number.isFinite(record.order)
      ? record.order
      : fallbackOrder;
  const createdAt =
    typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
      ? record.createdAt
      : now;
  const updatedAt =
    typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
      ? record.updatedAt
      : createdAt;
  const libraryId =
    normalizeLibraryId(record.libraryId) ?? (source === 'card' ? 'tavern' : undefined);
  return {
    id,
    name,
    enabled: record.enabled === true,
    source,
    order,
    targets: normalizeTargets(record.targets),
    createdAt,
    updatedAt,
    ...(libraryId ? { libraryId } : {}),
    ...(record.readOnly === true ? { readOnly: true } : {}),
    ...(typeof record.libraryPresetId === 'string' && record.libraryPresetId
      ? { libraryPresetId: record.libraryPresetId }
      : {}),
  };
}

/**
 * 构造默认人设摘要
 * @param now 当前时间
 * @returns 默认人设摘要
 */
export function buildDefaultPersonaSummary(now = Date.now()): PersonaSummary {
  return {
    id: DEFAULT_PERSONA_ID,
    name: DEFAULT_PERSONA_NAME,
    enabled: true,
    source: 'legacy',
    order: 0,
    targets: [],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 归一适用范围（含旧布尔开关迁移）。
 * info 存量数据 `followOtherRuntimes===true` 视为三项全开；其余回落默认（IDE+Harness 开）。
 * @param raw 落库范围
 * @param legacyFollow 旧「其他运行时跟随」布尔值
 * @returns 归一后的范围
 */
export function normalizeApplyScopes(
  raw: unknown,
  legacyFollow: boolean,
): PersonaApplyScopes {
  if (legacyFollow === true) {
    return { ide: true, harness: true, runtimes: true };
  }
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    ide: record.ide === undefined ? true : record.ide === true,
    harness: record.harness === undefined ? true : record.harness === true,
    runtimes: record.runtimes === true,
  };
}

/**
 * 构造默认注册表
 * @param now 当前时间
 * @returns 默认注册表
 */
export function buildDefaultRegistry(now = Date.now()): PersonaRegistry {
  return {
    version: 1,
    activePersonaId: DEFAULT_PERSONA_ID,
    applyScopes: { ide: true, harness: true, runtimes: false },
    stCompatEnabled: false,
    revision: 0,
    personas: [buildDefaultPersonaSummary(now)],
    threadOverrides: {},
  };
}

/**
 * 归一字符串映射
 * @param raw 原始值
 * @returns 字符串映射
 */
function normalizeStringMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key && typeof value === 'string' && value) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * 归一注册表（去重、补齐默认人设、修正生效引用）
 * @param raw 原始注册表
 * @param now 当前时间
 * @returns 归一后的注册表
 */
export function normalizeRegistry(raw: unknown, now = Date.now()): PersonaRegistry {
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const rawPersonas = Array.isArray(record.personas) ? record.personas : [];
  const seen = new Set<string>();
  const personas: PersonaSummary[] = [];
  for (let index = 0; index < rawPersonas.length; index += 1) {
    const rawRecord =
      rawPersonas[index] && typeof rawPersonas[index] === 'object' && !Array.isArray(rawPersonas[index])
        ? (rawPersonas[index] as Record<string, unknown>)
        : null;
    // info 已移除库的条目在读取时清理，避免遗留为无归属只读人设
    if (
      rawRecord &&
      typeof rawRecord.libraryId === 'string' &&
      rawRecord.libraryId &&
      !PERSONA_LIBRARIES.has(rawRecord.libraryId as PersonaLibraryId)
    ) {
      continue;
    }
    const summary = normalizePersonaSummary(rawPersonas[index], index, now);
    if (!summary || seen.has(summary.id)) {
      continue;
    }
    seen.add(summary.id);
    personas.push(summary);
  }
  // info 清理已移除库遗留的无归属只读条目
  for (let index = personas.length - 1; index >= 0; index -= 1) {
    const item = personas[index];
    if (item.readOnly && !item.libraryId && item.id !== DEFAULT_PERSONA_ID) {
      personas.splice(index, 1);
    }
  }
  // info 默认人设必须存在且启用，保证任何情况下都有兜底
  let defaultPersona = personas.find((item) => item.id === DEFAULT_PERSONA_ID);
  if (!defaultPersona) {
    defaultPersona = buildDefaultPersonaSummary(now);
    personas.push(defaultPersona);
  }
  defaultPersona.enabled = true;
  personas.sort((left, right) => left.order - right.order);
  const activeRaw =
    typeof record.activePersonaId === 'string' ? record.activePersonaId.trim() : '';
  const active = personas.find(
    (item) => item.id === activeRaw && item.enabled && item.libraryId !== 'tavern',
  );
  const revision =
    typeof record.revision === 'number' && Number.isFinite(record.revision)
      ? Math.max(0, Math.floor(record.revision))
      : 0;
  const threadOverrides = normalizeStringMap(record.threadOverrides);
  for (const [threadId, personaId] of Object.entries(threadOverrides)) {
    const target = personas.find((item) => item.id === personaId);
    if (!target || target.libraryId === 'tavern') {
      delete threadOverrides[threadId];
    }
  }
  return {
    version: 1,
    activePersonaId: active ? active.id : DEFAULT_PERSONA_ID,
    applyScopes: normalizeApplyScopes(record.applyScopes, record.followOtherRuntimes === true),
    stCompatEnabled: record.stCompatEnabled === true,
    revision,
    personas,
    threadOverrides,
  };
}

/**
 * 计算给定工作区下的匹配优先级
 * @param target 匹配规则
 * @param workspaceKey 工作区键（根路径）
 * @returns 优先级（越小越优先）或 -1 表示不匹配
 */
export function matchWorkspaceTarget(target: WorkspaceTarget, workspaceKey: string): number {
  const key = normalizeMatchValue(workspaceKey);
  const value = normalizeMatchValue(target.value);
  if (!key || !value) {
    return -1;
  }
  switch (target.match) {
    case 'exact':
      return key === value ? 0 : -1;
    case 'prefix':
      return key.startsWith(value) ? 1 : -1;
    case 'contains':
      return key.includes(value) ? 2 : -1;
    case 'regex':
      try {
        return new RegExp(target.value).test(key) ? 3 : -1;
      } catch {
        return -1;
      }
    default:
      return -1;
  }
}

/**
 * 解析生效人设（线程覆盖 > 工作区规则 > 全局生效 > 默认）
 * @param registry 注册表
 * @param workspaceKey 工作区键
 * @param threadId 线程标识
 * @returns 生效人设标识与命中方式
 */
export function resolveEffectivePersona(
  registry: PersonaRegistry,
  workspaceKey?: string,
  threadId?: string,
): { personaId: string; matchedBy: 'global' | 'workspace' | 'thread' } {
  const threadKey = typeof threadId === 'string' ? threadId.trim() : '';
  if (threadKey) {
    const overrideId = registry.threadOverrides[threadKey];
    if (overrideId) {
      const override = registry.personas.find(
        (item) => item.id === overrideId && item.enabled && item.libraryId !== 'tavern',
      );
      if (override) {
        return { personaId: override.id, matchedBy: 'thread' };
      }
    }
  }
  const key = typeof workspaceKey === 'string' ? workspaceKey.trim() : '';
  let best: { id: string; rank: number; order: number; index: number } | null = null;
  if (key) {
    for (let index = 0; index < registry.personas.length; index += 1) {
      const persona = registry.personas[index];
      if (!persona.enabled || persona.libraryId === 'tavern') {
        continue;
      }
      for (const target of persona.targets) {
        const rank = matchWorkspaceTarget(target, key);
        if (rank < 0) {
          continue;
        }
        const better =
          best === null ||
          rank < best.rank ||
          (rank === best.rank &&
            (persona.order < best.order ||
              (persona.order === best.order && index < best.index)));
        if (better) {
          best = { id: persona.id, rank, order: persona.order, index };
        }
      }
    }
  }
  if (best) {
    return { personaId: best.id, matchedBy: 'workspace' };
  }
  const active = registry.personas.find(
    (item) =>
      item.id === registry.activePersonaId && item.enabled && item.libraryId !== 'tavern',
  );
  if (active) {
    return { personaId: active.id, matchedBy: 'global' };
  }
  return { personaId: DEFAULT_PERSONA_ID, matchedBy: 'global' };
}

/**
 * 计算下一个排序权重
 * @param registry 注册表
 * @returns 排序权重
 */
export function nextPersonaOrder(registry: PersonaRegistry): number {
  return registry.personas.reduce((max, item) => Math.max(max, item.order), -1) + 1;
}

/**
 * 归一角色卡模式元信息
 * @param raw 原始值
 * @returns 合法元信息或 undefined
 */
function normalizeCardMode(raw: unknown): PersonaCardMode | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (record.container !== 'json' && record.container !== 'png' && record.container !== 'charx') {
    return undefined;
  }
  return {
    container: record.container,
    spec: typeof record.spec === 'string' && record.spec ? record.spec : 'chara_card_v2',
    importedAt:
      typeof record.importedAt === 'number' && Number.isFinite(record.importedAt)
        ? record.importedAt
        : 0,
    originalFile: typeof record.originalFile === 'string' ? record.originalFile : '',
  };
}

/**
 * 归一注入方式
 * @param value 原始值
 * @returns 合法注入方式或 undefined
 */
function normalizeInjectionMode(value: unknown): PersonaInjectionMode | undefined {
  return value === 'append' || value === 'replace' ? value : undefined;
}

/**
 * 归一单人设配置（复用 agentBehavior 归一，保留角色卡模式）
 * @param raw 原始配置
 * @returns 人设配置
 */
export function normalizePersonaConfig(raw: unknown): PersonaConfig {
  const behavior: AgentBehavior = normalizeAgentBehavior(raw);
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const cardMode = normalizeCardMode(record.cardMode);
  const injectionMode = normalizeInjectionMode(record.injectionMode);
  return {
    version: 1,
    ...behavior,
    ...(cardMode ? { cardMode } : {}),
    ...(injectionMode ? { injectionMode } : {}),
  };
}
