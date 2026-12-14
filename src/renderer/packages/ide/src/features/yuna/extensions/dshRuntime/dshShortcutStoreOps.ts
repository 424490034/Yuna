/**
 * dshShortcutStoreOps — 快捷键存储写操作。
 *
 * 负责命令登记校验、候选绑定描述与配置编辑（版本校验、冲突校验、覆盖写入）。
 */
import {
  normalizeDshShortcutBinding,
  overlappingDshBindings,
  presentDshShortcutBinding,
} from './dshShortcutBinding';
import type {
  DshNormalizedBinding,
  DshShortcutBinding,
  DshShortcutCommand,
  DshShortcutEdit,
  DshShortcutFixedCommand,
  DshShortcutPlatform,
  DshShortcutProfile,
  DshShortcutSaveResult,
} from './dshShortcutContracts';
import {
  buildShortcutConfigSnapshot,
  platformOfShortcutProfile,
  resolveShortcutBinding,
  type DshShortcutStoreState,
} from './dshShortcutCatalogOps';

/**
 * 注册快捷键命令（校验 id 唯一、默认键位合法与默认冲突）
 *
 * @param state 存储状态
 * @param command 命令
 * @param profile 当前档位
 * @param platform 当前平台
 * @returns 注销闭包
 */
export function registerShortcutCommand(
  state: DshShortcutStoreState,
  command: DshShortcutCommand,
  profile: DshShortcutProfile,
  platform: DshShortcutPlatform,
): () => void {
  if (!command.id.trim()) {
    throw new Error('Shortcut command id is required');
  }
  if (state.commands.has(command.id)) {
    throw new Error(`Duplicate shortcut command id: ${command.id}`);
  }
  for (const [entryProfile, binding] of Object.entries(command.defaults ?? {})) {
    if (binding) {
      normalizeDshShortcutBinding(binding, platformOfShortcutProfile(entryProfile as DshShortcutProfile));
    }
  }
  /** 新命令当前绑定 */
  const binding = resolveShortcutBinding(state, command, profile, platform);
  if (binding !== null) {
    for (const existing of state.commands.values()) {
      /** 既有命令绑定 */
      const existingBinding = resolveShortcutBinding(state, existing, profile, platform);
      if (existingBinding !== null && overlappingDshBindings(binding, existingBinding)) {
        throw new Error(`Shortcut conflict: ${command.id} overlaps ${existing.id}`);
      }
    }
  }
  state.commands.set(command.id, command);
  return () => {
    if (state.commands.get(command.id) !== command) {
      return;
    }
    state.commands.delete(command.id);
  };
}

/**
 * 注册固定不可改键命令
 *
 * @param state 存储状态
 * @param command 固定命令
 * @param platform 当前平台
 * @returns 注销闭包
 */
export function registerFixedShortcutCommand(
  state: DshShortcutStoreState,
  command: DshShortcutFixedCommand,
  platform: DshShortcutPlatform,
): () => void {
  if (state.fixedCommands.has(command.id)) {
    throw new Error(`Duplicate fixed shortcut command id: ${command.id}`);
  }
  for (const binding of command.bindings) {
    normalizeDshShortcutBinding(binding, platform);
  }
  state.fixedCommands.set(command.id, command);
  return () => {
    if (state.fixedCommands.get(command.id) !== command) {
      return;
    }
    state.fixedCommands.delete(command.id);
  };
}

/**
 * 描述候选绑定的规范化结果与冲突
 *
 * @param state 存储状态
 * @param binding 候选绑定
 * @param profile 当前档位
 * @param platform 当前平台
 * @returns 描述结果
 */
export function describeShortcutBinding(
  state: DshShortcutStoreState,
  binding: DshShortcutBinding | null,
  profile: DshShortcutProfile,
  platform: DshShortcutPlatform,
): { binding: DshNormalizedBinding | null; keys: readonly string[]; issue: string | null; conflicts: readonly string[] } {
  if (binding === null) {
    return { binding: null, keys: [], issue: null, conflicts: [] };
  }
  /** 规范化候选绑定 */
  const normalized = normalizeDshShortcutBinding(binding, platform);
  /** 冲突命令 id 列表 */
  const conflicts: string[] = [];
  for (const command of state.commands.values()) {
    /** 现有命令绑定 */
    const existing = resolveShortcutBinding(state, command, profile, platform);
    if (existing !== null && overlappingDshBindings(normalized, existing)) {
      conflicts.push(command.id);
    }
  }
  return {
    binding: normalized,
    keys: presentDshShortcutBinding(normalized, platform).keys,
    issue: null,
    conflicts,
  };
}

/**
 * 应用一次配置编辑（校验版本与冲突后写入覆盖表）
 *
 * @param state 存储状态
 * @param edit 编辑操作
 * @param expectedRevision 期望版本
 * @param profile 当前档位
 * @param platform 当前平台
 * @returns 保存结果
 */
export function applyShortcutEdit(
  state: DshShortcutStoreState,
  edit: DshShortcutEdit,
  expectedRevision: string,
  profile: DshShortcutProfile,
  platform: DshShortcutPlatform,
): DshShortcutSaveResult {
  /** 当前配置快照 */
  const snapshot = buildShortcutConfigSnapshot(state, profile);
  if (expectedRevision !== snapshot.revision) {
    return { status: 'stale', snapshot };
  }
  if (edit.type === 'reset-all') {
    state.overrides.clear();
  } else if (edit.type === 'reset') {
    state.overrides.delete(edit.id);
  } else if (edit.binding === null) {
    state.overrides.set(edit.id, null);
  } else {
    /** 规范化后的编辑绑定 */
    const normalized = normalizeDshShortcutBinding(edit.binding, platform);
    /** 与其它命令冲突的 id */
    const conflicts: string[] = [];
    for (const command of state.commands.values()) {
      if (command.id === edit.id) {
        continue;
      }
      /** 其它命令生效绑定 */
      const existing = resolveShortcutBinding(state, command, profile, platform);
      if (existing !== null && overlappingDshBindings(normalized, existing)) {
        conflicts.push(command.id);
      }
    }
    if (conflicts.length > 0) {
      return { status: 'conflict', snapshot, conflicts };
    }
    state.overrides.set(edit.id, normalized);
  }
  state.revision += 1;
  return { status: 'saved', snapshot: buildShortcutConfigSnapshot(state, profile) };
}
