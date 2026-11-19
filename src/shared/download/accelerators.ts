import { normalizeAccelerator } from './acceleratorKeys';

export type {
  AcceleratorPlatform,
  KeyboardLikeEvent,
  ParsedAccelerator,
} from './acceleratorKeys';
export {
  eventToAccelerator,
  formatAccelerator,
  isModifierKey,
  matchesAccelerator,
  normalizeAccelerator,
  parseAccelerator,
} from './acceleratorKeys';

/**
 * 查找快捷键冲突
 * @param accelerators 命令到快捷键的映射
 * @returns 冲突命令集合
 */
export const findAcceleratorConflicts = (
  accelerators: Record<string, string | null | undefined>,
): Record<string, string[]> => {
  const groups = new Map<string, string[]>();
  Object.entries(accelerators).forEach(([commandId, value]) => {
    const normalized = normalizeAccelerator(value);
    if (!normalized) {
      return;
    }
    const current = groups.get(normalized) ?? [];
    current.push(commandId);
    groups.set(normalized, current);
  });
  const conflicts: Record<string, string[]> = {};
  groups.forEach((commandIds) => {
    if (commandIds.length < 2) {
      return;
    }
    commandIds.forEach((commandId) => {
      conflicts[commandId] = commandIds.filter((item) => item !== commandId);
    });
  });
  return conflicts;
};
