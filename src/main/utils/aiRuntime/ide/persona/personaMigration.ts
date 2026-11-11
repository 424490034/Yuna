/**
 * personaMigration — 旧 agentBehavior 与 personality 目录到多人设结构的迁移。
 *
 * 首次启动创建 default 人设：复制旧 Markdown 文件并写入旧行为档位；
 * 旧目录与旧设置保留只读兜底，不删除。
 */
import { readAgentBehavior, type AgentBehavior } from '../prompts/agentBehaviorCore';
import { buildDefaultRegistry, DEFAULT_PERSONA_ID, normalizePersonaConfig, normalizeRegistry } from './personaCore';
import type { PersonaFileSet, PersonaRegistry, PersonaSummary } from './personaTypes';
import { defaultPersonaStore, type PersonaStore } from './personaStore';

/** 迁移依赖（测试可注入） */
export interface PersonaMigrationDeps {
  /** 人设存储 */
  store: PersonaStore;
  /** 旧行为档位读取 */
  readLegacyBehavior: () => AgentBehavior;
  /** 当前时间 */
  now: () => number;
}

/** 空白人设文件集合 */
function emptyFiles(): PersonaFileSet {
  return { IDENTITY: '', SOUL: '', AGENTS: '', USER: '' };
}

/**
 * 为单个人设补齐目录、配置与文件
 * @param deps 迁移依赖
 * @param summary 人设摘要
 * @param legacyFiles 旧文件集合（仅默认人设使用）
 * @param legacyBehavior 旧行为档位
 */
async function ensurePersonaScaffold(
  deps: PersonaMigrationDeps,
  summary: PersonaSummary,
  legacyFiles: PersonaFileSet,
  legacyBehavior: AgentBehavior,
): Promise<void> {
  const { store } = deps;
  const isDefault = summary.id === DEFAULT_PERSONA_ID;
  const dirExists = await store.personaDirExists(summary.id);
  if (!dirExists) {
    await store.ensurePersonaDir(summary.id);
    await store.writeFiles(summary.id, isDefault ? legacyFiles : emptyFiles());
  }
  const config = await store.readConfigRaw(summary.id);
  if (config === null) {
    await store.writeConfig(
      summary.id,
      normalizePersonaConfig(isDefault ? legacyBehavior : {}),
    );
  }
}

/**
 * 首次迁移：旧人格文件与行为档位写入 default 人设
 * @param deps 迁移依赖
 * @returns 迁移后的注册表
 */
async function migrateLegacy(deps: PersonaMigrationDeps): Promise<PersonaRegistry> {
  const { store } = deps;
  // info 迁移前先备份可能损坏的注册表（不存在时返回 null）
  await store.backupRegistry();
  const legacyFiles = await store.readLegacyFiles();
  const legacyBehavior = deps.readLegacyBehavior();
  const summary: PersonaSummary = {
    id: DEFAULT_PERSONA_ID,
    name: '默认人设',
    enabled: true,
    source: 'legacy',
    order: 0,
    targets: [],
    createdAt: deps.now(),
    updatedAt: deps.now(),
  };
  await ensurePersonaScaffold(deps, summary, legacyFiles, legacyBehavior);
  const registry = buildDefaultRegistry(deps.now());
  await store.writeRegistry(registry);
  return registry;
}

/**
 * 确保注册表就绪（缺失/损坏时迁移，已有结构时补齐目录）
 * @param deps 迁移依赖
 * @returns 归一后的注册表
 */
export async function ensurePersonaRegistry(
  deps: PersonaMigrationDeps,
): Promise<PersonaRegistry> {
  const raw = await deps.store.readRegistryRaw();
  if (raw === null) {
    return migrateLegacy(deps);
  }
  const registry = normalizeRegistry(raw, deps.now());
  const legacyFiles = await deps.store.readLegacyFiles();
  const legacyBehavior = deps.readLegacyBehavior();
  for (const summary of registry.personas) {
    await ensurePersonaScaffold(deps, summary, legacyFiles, legacyBehavior);
  }
  await deps.store.writeRegistry(registry);
  return registry;
}

/** 默认迁移依赖（应用运行态） */
export function defaultMigrationDeps(now: () => number = Date.now): PersonaMigrationDeps {
  return {
    store: defaultPersonaStore,
    readLegacyBehavior: readAgentBehavior,
    now,
  };
}
