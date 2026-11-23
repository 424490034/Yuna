import { useSyncExternalStore } from 'react';
import {
  DOWNLOAD_COMMANDS,
  DOWNLOAD_COMMAND_MAP,
} from '../../../../../shared/download/commands';
import {
  findAcceleratorConflicts,
  normalizeAccelerator,
} from '../../../../../shared/download/accelerators';
import {
  loadOverrides,
  persistOverrides,
  type CommandOverrides,
} from './bindingStorage';

/** 命令快捷键状态 */
export interface CommandBindingState {
  /** 自定义覆盖 */
  overrides: CommandOverrides;
  /** 生效快捷键 */
  effective: Record<string, string | null>;
  /** 快捷键冲突 */
  conflicts: Record<string, string[]>;
}

/** 修改绑定结果 */
export interface CommandBindingResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  reason?: 'unknown' | 'invalid' | 'conflict';
  /** 冲突命令 */
  conflictId?: string;
}

/**
 * 生成命令快捷键状态
 * @param overrides 覆盖表
 * @returns 状态
 */
const buildState = (overrides: CommandOverrides): CommandBindingState => {
  const effective: Record<string, string | null> = {};
  DOWNLOAD_COMMANDS.forEach((command) => {
    const hasOverride = Object.prototype.hasOwnProperty.call(
      overrides,
      command.id,
    );
    effective[command.id] = hasOverride
      ? normalizeAccelerator(overrides[command.id])
      : normalizeAccelerator(command.defaultAccelerator);
  });
  return {
    overrides,
    effective,
    conflicts: findAcceleratorConflicts(effective),
  };
};

/** 当前状态 */
let state = buildState(loadOverrides());

/** 订阅者集合 */
const listeners = new Set<() => void>();

/**
 * 更新状态并通知订阅者
 * @param overrides 覆盖表
 */
const commit = (overrides: CommandOverrides): void => {
  state = buildState(overrides);
  persistOverrides(overrides);
  listeners.forEach((listener) => listener());
};

/**
 * 订阅状态变化
 * @param listener 订阅函数
 * @returns 取消订阅
 */
export const subscribeCommandBindings = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * 获取当前状态
 * @returns 状态
 */
export const getCommandBindingState = (): CommandBindingState => state;

/**
 * 获取命令生效快捷键
 * @param commandId 命令标识
 * @returns 快捷键
 */
export const getCommandAccelerator = (commandId: string): string | null =>
  state.effective[commandId] ?? null;

/**
 * 获取全部生效快捷键
 * @returns 快捷键映射
 */
export const getEffectiveAccelerators = (): Record<string, string | null> =>
  state.effective;

/**
 * 修改命令快捷键
 * @param commandId 命令标识
 * @param accelerator 快捷键，空表示取消绑定
 * @returns 修改结果
 */
export const setCommandBinding = (
  commandId: string,
  accelerator: string | null,
): CommandBindingResult => {
  const command = DOWNLOAD_COMMAND_MAP[commandId];
  if (!command) {
    return { ok: false, reason: 'unknown' };
  }
  const normalized = normalizeAccelerator(accelerator);
  if (accelerator !== null && !normalized) {
    return { ok: false, reason: 'invalid' };
  }
  if (normalized) {
    const conflictId = Object.keys(state.effective).find(
      (otherId) =>
        otherId !== commandId && state.effective[otherId] === normalized,
    );
    if (conflictId) {
      return { ok: false, reason: 'conflict', conflictId };
    }
  }
  const next = { ...state.overrides };
  if (normalized === normalizeAccelerator(command.defaultAccelerator)) {
    delete next[commandId];
  } else {
    next[commandId] = normalized;
  }
  commit(next);
  return { ok: true };
};

/**
 * 清除命令快捷键绑定
 * @param commandId 命令标识
 */
export const clearCommandBinding = (commandId: string): void => {
  commit({ ...state.overrides, [commandId]: null });
};

/**
 * 恢复命令默认快捷键
 * @param commandId 命令标识
 */
export const resetCommandBinding = (commandId: string): void => {
  if (!Object.prototype.hasOwnProperty.call(state.overrides, commandId)) {
    return;
  }
  const next = { ...state.overrides };
  delete next[commandId];
  commit(next);
};

/**
 * 恢复全部默认快捷键
 */
export const resetAllCommandBindings = (): void => {
  if (Object.keys(state.overrides).length === 0) {
    return;
  }
  commit({});
};

/**
 * 订阅快捷键绑定状态
 * @returns 状态
 */
export const useCommandBindings = (): CommandBindingState =>
  useSyncExternalStore(
    subscribeCommandBindings,
    getCommandBindingState,
    getCommandBindingState,
  );
