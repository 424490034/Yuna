/**
 * cordisContributionRegistry — cordis 插件贡献的内存注册表。
 *
 * 职责：
 *   1. 插件 apply 期把工具/命令/技能登记进来（返回 disposer，随 fiber dispose 回收）
 *   2. 按插件 id 支持整插件回收
 *   3. 同名/同 slug 冲突 fail-loud（同一插件内重复注册视为插件缺陷）
 *
 * 约束：注册表只存内存快照，不落盘；宿主聚合口每次投影时读取。
 */
import type {
  CordisCommandContribution,
  CordisSkillContribution,
  CordisToolContribution,
} from './cordisContributionTypes';
import { getSharedPluginState } from '../sharedPluginState';

/** 注册表容器（三类贡献按插件 id 分组，便于整插件回收） */
interface RegistryStore {
  /** 工具（key = 工具名） */
  tools: Map<string, { pluginId: string; item: CordisToolContribution }>;
  /** 命令（key = slash） */
  commands: Map<string, { pluginId: string; item: CordisCommandContribution }>;
  /** 技能（key = slug） */
  skills: Map<string, { pluginId: string; item: CordisSkillContribution }>;
}

/** 注册表与变更版本号（跨 chunk 共享单例） */
const registryState = getSharedPluginState('cordisContributionRegistry.state', () => ({
  /** 模块级注册表 */
  store: {
    tools: new Map<string, { pluginId: string; item: CordisToolContribution }>(),
    commands: new Map<string, { pluginId: string; item: CordisCommandContribution }>(),
    skills: new Map<string, { pluginId: string; item: CordisSkillContribution }>(),
  } as RegistryStore,
  /** 注册表变更版本号（宿主运行态缓存失效用，任何增删都递增） */
  version: 0,
}));
const store = registryState.store;

/**
 * 读取注册表变更版本号
 *
 * @returns 单调递增版本号
 */
export function getCordisContributionVersion(): number {
  return registryState.version;
}

/** 技能描述归一长度上限（catalog 展示口径） */
const SKILL_DESCRIPTION_MAX = 500;

/**
 * 归一技能描述（折叠空白并截断到 catalog 上限）
 *
 * @param raw 原始描述
 * @returns 归一后的描述
 */
function normalizeSkillDescription(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  return collapsed.length > SKILL_DESCRIPTION_MAX
    ? `${collapsed.slice(0, SKILL_DESCRIPTION_MAX - 1)}…`
    : collapsed;
}

/**
 * 注册一条贡献（统一冲突检测与 disposer 生成）
 *
 * @param map 目标容器
 * @param key 冲突键
 * @param pluginId 插件 id
 * @param item 贡献条目
 * @param label 类型标签（错误提示用）
 * @returns 取消注册函数（幂等）
 */
function insertContribution<T>(
  map: Map<string, { pluginId: string; item: T }>,
  key: string,
  pluginId: string,
  item: T,
  label: string,
): () => void {
  if (map.has(key)) {
    const existing = map.get(key);
    throw new Error(
      `cordis ${label} "${key}" already registered by plugin "${existing?.pluginId ?? 'unknown'}"`,
    );
  }
  map.set(key, { pluginId, item });
  registryState.version += 1;
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const current = map.get(key);
    // info 仅移除本次注册的条目（避免误删被其他插件重新占用的同名项）
    if (current && current.item === item) {
      map.delete(key);
      registryState.version += 1;
    }
  };
}

/**
 * 注册工具贡献
 *
 * @param item 工具贡献（含插件 id）
 * @returns 取消注册函数
 */
export function registerCordisTool(
  item: CordisToolContribution,
): () => void {
  return insertContribution(store.tools, item.name, item.pluginId, item, 'tool');
}

/**
 * 注册命令贡献
 *
 * @param item 命令贡献（含插件 id）
 * @returns 取消注册函数
 */
export function registerCordisCommand(
  item: CordisCommandContribution,
): () => void {
  return insertContribution(store.commands, item.slash, item.pluginId, item, 'command');
}

/**
 * 注册技能贡献（描述按 catalog 口径归一）
 *
 * @param item 技能贡献（含插件 id）
 * @returns 取消注册函数
 */
export function registerCordisSkill(
  item: CordisSkillContribution,
): () => void {
  const normalized: CordisSkillContribution = {
    ...item,
    description: normalizeSkillDescription(item.description),
  };
  return insertContribution(store.skills, normalized.slug, normalized.pluginId, normalized, 'skill');
}

/**
 * 按 slug 撤销技能贡献（技能候选切换/回退时使用）
 *
 * @param slug 技能标识
 */
export function unregisterCordisSkill(slug: string): void {
  if (store.skills.delete(slug)) {
    registryState.version += 1;
  }
}

/**
 * 读取全部已注册贡献（按注册顺序）
 *
 * @returns 三类贡献数组
 */
export function listCordisContributions(): {
  tools: CordisToolContribution[];
  commands: CordisCommandContribution[];
  skills: CordisSkillContribution[];
} {
  return {
    tools: [...store.tools.values()].map((entry) => entry.item),
    commands: [...store.commands.values()].map((entry) => entry.item),
    skills: [...store.skills.values()].map((entry) => entry.item),
  };
}

/**
 * 回收贡献（不传 pluginId 时清空全部，供测试/热重启使用）
 *
 * @param pluginId 插件 id（可选）
 */
export function disposeCordisContributions(pluginId?: string): void {
  const shouldRemove = (owner: string): boolean => pluginId === undefined || owner === pluginId;
  let removed = 0;
  for (const [key, entry] of [...store.tools.entries()]) {
    if (shouldRemove(entry.pluginId)) {
      store.tools.delete(key);
      removed += 1;
    }
  }
  for (const [key, entry] of [...store.commands.entries()]) {
    if (shouldRemove(entry.pluginId)) {
      store.commands.delete(key);
      removed += 1;
    }
  }
  for (const [key, entry] of [...store.skills.entries()]) {
    if (shouldRemove(entry.pluginId)) {
      store.skills.delete(key);
      removed += 1;
    }
  }
  // info 有任何回收才递增版本，避免空清理触发无谓的宿主缓存失效
  if (removed > 0) {
    registryState.version += 1;
  }
}
