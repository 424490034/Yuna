/**
 * personaService — 多人设的对外聚合入口（注册表、配置、文件、生效解析）。
 *
 * 所有写操作递增 revision 并广播 prompt_catalog_updated，下一轮生效。
 */
import fs from 'node:fs/promises';
import {
  DEFAULT_PERSONA_ID,
  DEFAULT_PERSONA_NAME,
  createPersonaId,
  isValidPersonaId,
  nextPersonaOrder,
  normalizePersonaConfig,
  normalizeTargets,
  resolveEffectivePersona,
} from './personaCore';
import { ensurePersonaRegistry, defaultMigrationDeps } from './personaMigration';
import { ensureLibraryPersonas } from './personaLibrarySeed';
import { defaultPersonaStore, type PersonaStore } from './personaStore';
import type {
  EffectivePersona,
  PersonaApplyScopes,
  PersonaLibraryId,
  PersonaConfig,
  PersonaFileName,
  PersonaFileSet,
  PersonaListState,
  PersonaRegistry,
  PersonaSource,
  PersonaSummary,
  WorkspaceTarget,
} from './personaTypes';

/** 注册表缓存（写入时同步更新） */
let registryCache: PersonaRegistry | null = null;

/** 初始化进行中的 Promise（避免并发重复迁移） */
let initPromise: Promise<PersonaRegistry> | null = null;

/** 人设服务依赖（测试可注入） */
export interface PersonaServiceDeps {
  /** 人设存储 */
  store: PersonaStore;
  /** 初始化注册表 */
  ensureRegistry: () => Promise<PersonaRegistry>;
  /** 变更通知 */
  notifyChanged: () => Promise<void>;
}

/**
 * 通知提示词目录变更（清线程级缓存并广播）
 */
async function defaultNotifyChanged(): Promise<void> {
  try {
    const { notifyPromptCatalogChanged } = await import(
      '../../../nodeServer/server/ideAsync/agentBehaviorSettingsCore'
    );
    await notifyPromptCatalogChanged();
  } catch {
    // info 通知失败不阻塞写入
  }
}

/** 默认服务依赖 */
function defaultDeps(): PersonaServiceDeps {
  return {
    store: defaultPersonaStore,
    ensureRegistry: async () =>
      ensureLibraryPersonas(
        await ensurePersonaRegistry(defaultMigrationDeps()),
        defaultPersonaStore,
      ),
    notifyChanged: defaultNotifyChanged,
  };
}

/**
 * 确保注册表就绪
 * @param deps 服务依赖
 * @returns 注册表
 */
async function ensureReady(deps: PersonaServiceDeps): Promise<PersonaRegistry> {
  if (registryCache) {
    return registryCache;
  }
  if (!initPromise) {
    initPromise = deps.ensureRegistry().then((registry) => {
      registryCache = registry;
      return registry;
    });
  }
  return initPromise;
}

/**
 * 写入注册表并刷新缓存与通知
 * @param deps 服务依赖
 * @param registry 新注册表
 */
async function persistRegistry(
  deps: PersonaServiceDeps,
  registry: PersonaRegistry,
): Promise<void> {
  const next: PersonaRegistry = {
    ...registry,
    revision: registry.revision + 1,
  };
  await deps.store.writeRegistry(next);
  registryCache = next;
  await deps.notifyChanged();
}

/**
 * 克隆注册表（避免直接修改缓存）
 * @param registry 原注册表
 * @returns 克隆
 */
function cloneRegistry(registry: PersonaRegistry): PersonaRegistry {
  return structuredClone(registry);
}

/**
 * 查找人设摘要
 * @param registry 注册表
 * @param id 人设标识
 * @returns 摘要
 */
function requireSummary(registry: PersonaRegistry, id: string): PersonaSummary {
  const summary = registry.personas.find((item) => item.id === id);
  if (!summary) {
    throw new Error(`persona-not-found:${id}`);
  }
  return summary;
}

/**
 * 读取人设清单与当前工作区生效人设
 * @param workspaceKey 工作区键
 * @param deps 服务依赖
 * @returns 清单状态
 */
export async function listPersonas(
  workspaceKey?: string,
  threadId?: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaListState> {
  const registry = await ensureReady(deps);
  const effective = resolveEffectivePersona(registry, workspaceKey, threadId);
  return {
    registry,
    effectivePersonaId: effective.personaId,
    matchedBy: effective.matchedBy,
  };
}

/**
 * 读取单个人设的摘要、配置与文件
 * @param id 人设标识
 * @param deps 服务依赖
 * @returns 人设状态
 */
export async function getPersonaState(
  id: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<{ summary: PersonaSummary; config: PersonaConfig; files: PersonaFileSet }> {
  const registry = await ensureReady(deps);
  const summary = requireSummary(registry, id);
  const [config, files] = await Promise.all([
    deps.store.readConfigRaw(id),
    deps.store.readFiles(id),
  ]);
  return {
    summary,
    config: normalizePersonaConfig(config ?? {}),
    files,
  };
}

/**
 * 创建人设（默认停用）
 * @param input 创建参数
 * @param deps 服务依赖
 * @returns 新人设摘要
 */
export async function createPersona(
  input: {
    id?: string;
    name?: string;
    source?: PersonaSource;
    libraryId?: PersonaLibraryId;
    readOnly?: boolean;
    libraryPresetId?: string;
    enabled?: boolean;
    config?: Partial<PersonaConfig>;
    files?: PersonaFileSet;
  } = {},
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaSummary> {
  const registry = await ensureReady(deps);
  const next = cloneRegistry(registry);
  const now = Date.now();
  const id =
    input.id && isValidPersonaId(input.id)
      ? input.id
      : createPersonaId(next.personas.map((item) => item.id));
  if (next.personas.some((item) => item.id === id)) {
    throw new Error(`persona-exists:${id}`);
  }
  const name = (input.name ?? '').trim() || `人设 ${next.personas.length + 1}`;
  const summary: PersonaSummary = {
    id,
    name: name.slice(0, 80),
    enabled: input.enabled === true,
    source: input.source === 'card' ? 'card' : 'manual',
    order: nextPersonaOrder(next),
    targets: [],
    createdAt: now,
    updatedAt: now,
    ...(input.libraryId ? { libraryId: input.libraryId } : {}),
    ...(input.readOnly ? { readOnly: true } : {}),
    ...(input.libraryPresetId ? { libraryPresetId: input.libraryPresetId } : {}),
  };
  next.personas.push(summary);
  await deps.store.ensurePersonaDir(id);
  await deps.store.writeConfig(id, normalizePersonaConfig(input.config ?? {}));
  await deps.store.writeFiles(
    id,
    input.files ?? { IDENTITY: '', SOUL: '', AGENTS: '', USER: '' },
  );
  await persistRegistry(deps, next);
  return summary;
}

/**
 * 更新人设（名称、配置、工作区规则）
 * @param input 更新参数
 * @param deps 服务依赖
 * @returns 更新后的摘要
 */
export async function updatePersona(
  input: {
    id: string;
    name?: string;
    source?: PersonaSource;
    config?: Partial<PersonaConfig>;
    targets?: WorkspaceTarget[];
  },
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaSummary> {
  const registry = await ensureReady(deps);
  const next = cloneRegistry(registry);
  const summary = requireSummary(next, input.id);
  if (input.source) {
    summary.source = input.source;
  }
  if (typeof input.name === 'string') {
    const name = input.name.trim();
    if (name) {
      summary.name = name.slice(0, 80);
    }
  }
  if (input.targets !== undefined) {
    summary.targets = normalizeTargets(input.targets);
  }
  summary.updatedAt = Date.now();
  if (input.config !== undefined) {
    const existing = (await deps.store.readConfigRaw(input.id)) as Record<string, unknown> | null;
    const merged = {
      ...(existing ?? {}),
      ...input.config,
    };
    await deps.store.writeConfig(input.id, normalizePersonaConfig(merged));
  }
  await persistRegistry(deps, next);
  return summary;
}

/**
 * 复制人设到主库（去掉库归属，生成可编辑副本）
 * @param sourceId 源人设标识
 * @param deps 服务依赖
 * @returns 新副本摘要
 */
export async function copyPersonaToOriginal(
  sourceId: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaSummary> {
  const source = await getPersonaState(sourceId, deps);
  const created = await createPersona(
    {
      name: `${source.summary.name} 副本`,
      source: 'manual',
      config: source.config,
      files: source.files,
    },
    deps,
  );
  const card = await deps.store.readCard(sourceId);
  if (card) {
    await deps.store.writeCard(created.id, card);
  }
  const lorebook = await deps.store.readLorebook(sourceId);
  if (lorebook) {
    await deps.store.writeLorebook(created.id, lorebook);
  }
  const original = await deps.store.readOriginalCard(sourceId);
  if (original) {
    await deps.store.writeOriginalCard(created.id, original.ext, original.bytes);
  }
  return created;
}

/**
 * 删除人设（默认人设不可删除）
 * @param id 人设标识
 * @param deps 服务依赖
 * @returns 删除结果
 */
export async function deletePersona(
  id: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<{ ok: true; clearedActive: boolean }> {
  if (id === DEFAULT_PERSONA_ID) {
    throw new Error('default-persona-protected');
  }
  const registry = await ensureReady(deps);
  const next = cloneRegistry(registry);
  requireSummary(next, id);
  next.personas = next.personas.filter((item) => item.id !== id);
  for (const [threadId, personaId] of Object.entries(next.threadOverrides)) {
    if (personaId === id) {
      delete next.threadOverrides[threadId];
    }
  }
  const clearedActive = next.activePersonaId === id;
  if (clearedActive) {
    next.activePersonaId = DEFAULT_PERSONA_ID;
  }
  await deps.store.deletePersonaDir(id);
  await persistRegistry(deps, next);
  return { ok: true, clearedActive };
}

/**
 * 启用/停用人设
 * @param id 人设标识
 * @param enabled 是否启用
 * @param deps 服务依赖
 * @returns 更新后的摘要
 */
export async function setPersonaEnabled(
  id: string,
  enabled: boolean,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaSummary> {
  if (id === DEFAULT_PERSONA_ID && !enabled) {
    throw new Error('default-persona-protected');
  }
  const registry = await ensureReady(deps);
  const next = cloneRegistry(registry);
  const summary = requireSummary(next, id);
  summary.enabled = enabled;
  summary.updatedAt = Date.now();
  if (!enabled && next.activePersonaId === id) {
    next.activePersonaId = DEFAULT_PERSONA_ID;
  }
  if (!enabled) {
    for (const [threadId, personaId] of Object.entries(next.threadOverrides)) {
      if (personaId === id) {
        delete next.threadOverrides[threadId];
      }
    }
  }
  await persistRegistry(deps, next);
  return summary;
}

/**
 * 设置全局生效人设（必须已启用）
 * @param id 人设标识
 * @param deps 服务依赖
 * @returns 更新后的摘要
 */
export async function setActivePersona(
  id: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaSummary> {
  const registry = await ensureReady(deps);
  const next = cloneRegistry(registry);
  const summary = requireSummary(next, id);
  if (summary.libraryId === 'tavern') {
    throw new Error('persona-tavern-mode-separate');
  }
  if (!summary.enabled) {
    throw new Error('persona-not-enabled');
  }
  next.activePersonaId = id;
  summary.updatedAt = Date.now();
  await persistRegistry(deps, next);
  return summary;
}

/**
 * 设置工作区匹配规则
 * @param id 人设标识
 * @param targets 规则列表
 * @param deps 服务依赖
 * @returns 更新后的摘要
 */
export async function setPersonaTargets(
  id: string,
  targets: WorkspaceTarget[],
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaSummary> {
  return updatePersona({ id, targets }, deps);
}

/**
 * 读取人设文件
 * @param id 人设标识
 * @param deps 服务依赖
 * @returns 文件集合
 */
export async function readPersonaFiles(
  id: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaFileSet> {
  const registry = await ensureReady(deps);
  requireSummary(registry, id);
  return deps.store.readFiles(id);
}

/**
 * 写入人设文件
 * @param id 人设标识
 * @param file 文件键
 * @param content 内容
 * @param deps 服务依赖
 */
export async function writePersonaFile(
  id: string,
  file: PersonaFileName,
  content: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<void> {
  const registry = await ensureReady(deps);
  requireSummary(registry, id);
  await deps.store.writeFile(id, file, content);
  await persistRegistry(deps, registry);
}

/**
 * 读取人设适用范围
 * @param deps 服务依赖
 * @returns 适用范围
 */
export async function getPersonaApplyScopes(
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaApplyScopes> {
  const registry = await ensureReady(deps);
  return registry.applyScopes;
}

/**
 * 设置人设适用范围
 * @param scopes 适用范围
 * @param deps 服务依赖
 */
export async function setPersonaApplyScopes(
  scopes: PersonaApplyScopes,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<void> {
  const registry = await ensureReady(deps);
  const next = cloneRegistry(registry);
  next.applyScopes = {
    ide: scopes.ide === true,
    harness: scopes.harness === true,
    runtimes: scopes.runtimes === true,
  };
  await persistRegistry(deps, next);
}

/**
 * 设置 SillyTavern 高级能力总开关
 * @param enabled 是否开启
 * @param deps 服务依赖
 */
export async function setStCompatEnabled(
  enabled: boolean,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<void> {
  const registry = await ensureReady(deps);
  const next = cloneRegistry(registry);
  next.stCompatEnabled = enabled;
  await persistRegistry(deps, next);
}

/**
 * 设置线程级人设覆盖
 * @param threadId 线程标识
 * @param personaId 人设标识
 * @param deps 服务依赖
 */
export async function setPersonaThreadOverride(
  threadId: string,
  personaId: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<void> {
  const key = threadId.trim();
  if (!key) {
    throw new Error('invalid-thread-id');
  }
  const registry = await ensureReady(deps);
  const next = cloneRegistry(registry);
  const summary = requireSummary(next, personaId);
  if (summary.libraryId === 'tavern') {
    throw new Error('persona-tavern-mode-separate');
  }
  if (!summary.enabled) {
    throw new Error('persona-not-enabled');
  }
  next.threadOverrides[key] = personaId;
  await persistRegistry(deps, next);
}

/**
 * 清除线程级人设覆盖
 * @param threadId 线程标识
 * @param deps 服务依赖
 */
export async function clearPersonaThreadOverride(
  threadId: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<void> {
  const key = threadId.trim();
  if (!key) {
    return;
  }
  const registry = await ensureReady(deps);
  if (!(key in registry.threadOverrides)) {
    return;
  }
  const next = cloneRegistry(registry);
  delete next.threadOverrides[key];
  await persistRegistry(deps, next);
}

/**
 * 解析当前工作区的生效人设（含配置与文件）
 * @param workspaceKey 工作区键
 * @param deps 服务依赖
 * @returns 生效人设
 */
export async function resolveEffectivePersonaState(
  workspaceKey?: string,
  threadId?: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<EffectivePersona> {
  const registry = await ensureReady(deps);
  const effective = resolveEffectivePersona(registry, workspaceKey, threadId);
  const summary = requireSummary(registry, effective.personaId);
  const [config, files] = await Promise.all([
    deps.store.readConfigRaw(summary.id),
    deps.store.readFiles(summary.id),
  ]);
  return {
    personaId: summary.id,
    revision: registry.revision,
    summary,
    config: normalizePersonaConfig(config ?? {}),
    files,
    matchedBy: effective.matchedBy,
    stCompatEnabled: registry.stCompatEnabled,
  };
}

/**
 * 读取生效人设配置（注入用）
 * @param workspaceKey 工作区键
 * @param deps 服务依赖
 * @returns 人设配置
 */
export async function readEffectivePersonaConfig(
  workspaceKey?: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaConfig> {
  return (await resolveEffectivePersonaState(workspaceKey, undefined, deps)).config;
}

/**
 * 读取生效人设文件（注入用）
 * @param workspaceKey 工作区键
 * @param deps 服务依赖
 * @returns 文件集合
 */
export async function readEffectivePersonaFiles(
  workspaceKey?: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<PersonaFileSet> {
  return (await resolveEffectivePersonaState(workspaceKey, undefined, deps)).files;
}

/**
 * 读取生效人设缓存指纹（人设标识 + 修订号 + 文件时间戳）
 * @param workspaceKey 工作区键
 * @param deps 服务依赖
 * @returns 指纹字符串
 */
export async function getEffectivePersonaFingerprint(
  workspaceKey?: string,
  threadId?: string,
  deps: PersonaServiceDeps = defaultDeps(),
): Promise<string> {
  const state = await resolveEffectivePersonaState(workspaceKey, threadId, deps);
  const stamp = async (filePath: string): Promise<string> => {
    try {
      const stat = await fs.stat(filePath);
      return `${stat.mtimeMs}:${stat.size}`;
    } catch {
      return '0:0';
    }
  };
  const files = await Promise.all([
    stamp(deps.store.configPath(state.personaId)),
    stamp(deps.store.filePath(state.personaId, 'IDENTITY')),
    stamp(deps.store.filePath(state.personaId, 'SOUL')),
    stamp(deps.store.filePath(state.personaId, 'AGENTS')),
    stamp(deps.store.filePath(state.personaId, 'USER')),
  ]);
  return [state.personaId, String(state.revision), ...files].join('|');
}

/**
 * 测试/运行时重置缓存
 */
export function resetPersonaServiceCache(): void {
  registryCache = null;
  initPromise = null;
}

/**
 * 确保默认人设存在（供旧设置面板兼容读取使用）
 * @returns 默认人设配置
 */
export async function readDefaultPersonaConfig(): Promise<PersonaConfig> {
  const registry = registryCache ?? (await ensurePersonaRegistry(defaultMigrationDeps()));
  registryCache = registry;
  const summary = registry.personas.find((item) => item.id === DEFAULT_PERSONA_ID);
  if (!summary) {
    return normalizePersonaConfig({});
  }
  return normalizePersonaConfig((await defaultPersonaStore.readConfigRaw(summary.id)) ?? {});
}

/** 默认人设名称导出（供 UI 展示） */
export { DEFAULT_PERSONA_NAME };
