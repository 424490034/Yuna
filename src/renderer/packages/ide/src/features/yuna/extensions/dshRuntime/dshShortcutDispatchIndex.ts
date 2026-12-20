/** 快捷键事件索引：注册或配置变化时预计算，键盘热路径只做一次哈希查找。 */

import { dshShortcutBindingKey, normalizeDshShortcutBinding } from './dshShortcutBinding';
import type {
  DshShortcutCommand,
  DshShortcutFixedCommand,
  DshShortcutPlatform,
  DshShortcutProfile,
} from './dshShortcutContracts';
import {
  collectShortcutConflicts,
  resolveShortcutBinding,
  type DshShortcutStoreState,
} from './dshShortcutCatalogOps';

/** 预计算的快捷键派发索引 */
export interface DshShortcutDispatchIndex {
  /** 普通命令：手势键 → 命令列表 */
  readonly commands: ReadonlyMap<string, readonly DshShortcutCommand[]>;
  /** 固定命令：手势键 → 固定命令列表 */
  readonly fixed: ReadonlyMap<string, readonly DshShortcutFixedCommand[]>;
}

/** 从事件生成与规范化绑定一致的索引键 */
export function shortcutGestureKey(gesture: {
  readonly code: string;
  readonly control: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly meta: boolean;
}): string {
  const modifiers = [
    ...(gesture.control ? ['control'] : []),
    ...(gesture.alt ? ['alt'] : []),
    ...(gesture.shift ? ['shift'] : []),
    ...(gesture.meta ? ['meta'] : []),
    gesture.code,
  ];
  return modifiers.join('+');
}

/** 构建当前配置下的派发索引，冲突命令不进入可执行索引 */
export function buildDshShortcutDispatchIndex(
  state: DshShortcutStoreState,
  profile: DshShortcutProfile,
  platform: DshShortcutPlatform,
): DshShortcutDispatchIndex {
  const conflicts = collectShortcutConflicts(state, profile, platform);
  const commands = new Map<string, DshShortcutCommand[]>();
  for (const command of state.commands.values()) {
    if ((conflicts.get(command.id) ?? []).length > 0) continue;
    const binding = resolveShortcutBinding(state, command, profile, platform);
    if (!binding || binding.secondCode !== undefined) continue;
    const key = dshShortcutBindingKey(binding);
    const list = commands.get(key) ?? [];
    list.push(command);
    commands.set(key, list);
  }
  const fixed = new Map<string, DshShortcutFixedCommand[]>();
  for (const command of state.fixedCommands.values()) {
    const keys = new Set<string>();
    for (const rawBinding of command.bindings) {
      const binding = normalizeDshShortcutBinding(rawBinding, platform);
      if (binding.secondCode !== undefined) continue;
      const key = dshShortcutBindingKey(binding);
      if (keys.has(key)) continue;
      keys.add(key);
      const list = fixed.get(key) ?? [];
      list.push(command);
      fixed.set(key, list);
    }
  }
  return { commands, fixed };
}
