/**
 * dshShortcutCatalogOps — 快捷键存储状态与快照构建。
 *
 * 定义服务共享状态，负责生效绑定解析、冲突表计算，以及目录/固定目录/配置快照构建。
 */
import {
  normalizeDshShortcutBinding,
  overlappingDshBindings,
  presentDshShortcutBinding,
} from './dshShortcutBinding';
import type {
  DshNormalizedBinding,
  DshShortcutBinding,
  DshShortcutCatalogEntry,
  DshShortcutCommand,
  DshShortcutConfigSnapshot,
  DshShortcutFixedCatalogEntry,
  DshShortcutFixedCommand,
  DshShortcutPlatform,
  DshShortcutProfile,
} from './dshShortcutContracts';

/** 快捷键服务共享存储状态 */
export interface DshShortcutStoreState {
  /** 已注册命令（按注册序派发） */
  readonly commands: Map<string, DshShortcutCommand>;
  /** 已注册固定命令 */
  readonly fixedCommands: Map<string, DshShortcutFixedCommand>;
  /** 用户覆盖（null 表示显式解绑） */
  readonly overrides: Map<string, DshNormalizedBinding | null>;
  /** 配置版本号 */
  revision: number;
}

/**
 * 创建空存储状态
 *
 * @returns 初始状态
 */
export function createDshShortcutStoreState(): DshShortcutStoreState {
  return { commands: new Map(), fixedCommands: new Map(), overrides: new Map(), revision: 0 };
}

/**
 * 从 profile 解析对应平台
 *
 * @param profile 绑定档位
 * @returns 平台分类
 */
export function platformOfShortcutProfile(profile: DshShortcutProfile): DshShortcutPlatform {
  if (profile.endsWith(':macos')) {
    return 'macos';
  }
  return profile.endsWith(':windows') ? 'windows' : 'linux';
}

/**
 * 安全读取命令标签
 *
 * @param command 快捷键命令
 * @returns 标签文案（读取失败回落命令 id）
 */
export function readShortcutCommandLabel(command: Pick<DshShortcutCommand, 'id' | 'label'>): string {
  try {
    return command.label();
  } catch {
    return command.id;
  }
}

/**
 * 解析命令当前生效绑定
 *
 * @param state 存储状态
 * @param command 命令
 * @param profile 当前档位
 * @param platform 当前平台
 * @returns 规范化绑定或 null
 */
export function resolveShortcutBinding(
  state: DshShortcutStoreState,
  command: DshShortcutCommand,
  profile: DshShortcutProfile,
  platform: DshShortcutPlatform,
): DshNormalizedBinding | null {
  if (state.overrides.has(command.id)) {
    return state.overrides.get(command.id) ?? null;
  }
  /** 当前 profile 的默认绑定 */
  const declared = command.defaults?.[profile];
  return declared ? normalizeDshShortcutBinding(declared, platform) : null;
}

/**
 * 计算冲突表（命令 id → 冲突命令 id 列表）
 *
 * @param state 存储状态
 * @param profile 当前档位
 * @param platform 当前平台
 * @returns 冲突映射
 */
export function collectShortcutConflicts(
  state: DshShortcutStoreState,
  profile: DshShortcutProfile,
  platform: DshShortcutPlatform,
): Map<string, string[]> {
  /** 命令列表 */
  const entries = [...state.commands.values()];
  /** 冲突结果 */
  const result = new Map<string, string[]>();
  for (const command of entries) {
    /** 当前命令绑定 */
    const binding = resolveShortcutBinding(state, command, profile, platform);
    /** 冲突命令 id 列表 */
    const conflicts: string[] = [];
    if (binding !== null) {
      for (const other of entries) {
        if (other === command) {
          continue;
        }
        /** 对方命令绑定 */
        const otherBinding = resolveShortcutBinding(state, other, profile, platform);
        if (otherBinding !== null && overlappingDshBindings(binding, otherBinding)) {
          conflicts.push(other.id);
        }
      }
    }
    result.set(command.id, conflicts);
  }
  return result;
}

/**
 * 构建命令目录快照
 *
 * @param state 存储状态
 * @param profile 当前档位
 * @param platform 当前平台
 * @returns 目录行列表
 */
export function buildShortcutCatalog(
  state: DshShortcutStoreState,
  profile: DshShortcutProfile,
  platform: DshShortcutPlatform,
): readonly DshShortcutCatalogEntry[] {
  /** 冲突表 */
  const conflicts = collectShortcutConflicts(state, profile, platform);
  return Object.freeze(
    [...state.commands.values()].map((command): DshShortcutCatalogEntry => {
      /** 当前生效绑定 */
      const binding = resolveShortcutBinding(state, command, profile, platform);
      /** 键帽展示 */
      const presented = presentDshShortcutBinding(binding, platform);
      return Object.freeze({
        id: command.id,
        label: readShortcutCommandLabel(command),
        aliases: Object.freeze([...(command.aliases ?? [])]),
        keys: Object.freeze(presented.keys),
        aria: presented.aria,
        binding,
        modified: state.overrides.has(command.id),
        conflicts: Object.freeze([...(conflicts.get(command.id) ?? [])]),
        issue: null,
      });
    }),
  );
}

/**
 * 构建固定命令目录快照
 *
 * @param state 存储状态
 * @param platform 当前平台
 * @returns 固定命令行列表
 */
export function buildFixedShortcutCatalog(
  state: DshShortcutStoreState,
  platform: DshShortcutPlatform,
): readonly DshShortcutFixedCatalogEntry[] {
  return Object.freeze(
    [...state.fixedCommands.values()].map((command): DshShortcutFixedCatalogEntry => {
      /** 规范化绑定列表 */
      const bindings = command.bindings.map((binding) => normalizeDshShortcutBinding(binding, platform));
      return Object.freeze({
        id: command.id,
        label: readShortcutCommandLabel(command),
        keys: Object.freeze([...command.keys]),
        bindings: Object.freeze(bindings),
        group: command.group,
      });
    }),
  );
}

/**
 * 构建配置快照
 *
 * @param state 存储状态
 * @param profile 当前档位
 * @returns 配置快照
 */
export function buildShortcutConfigSnapshot(
  state: DshShortcutStoreState,
  profile: DshShortcutProfile,
): DshShortcutConfigSnapshot {
  /** 当前 profile 覆盖表 */
  const profileOverrides: Record<string, DshShortcutBinding | null> = {};
  for (const [id, binding] of state.overrides) {
    profileOverrides[id] = binding;
  }
  return Object.freeze({
    revision: String(state.revision),
    sequence: state.revision,
    document: Object.freeze({
      schemaVersion: 1 as const,
      profiles: Object.freeze({ [profile]: Object.freeze(profileOverrides) }),
    }),
    status: 'ready' as const,
    error: null,
    usingDefaults: state.overrides.size === 0,
  });
}
