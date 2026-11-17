/**
 * memoryGlobalScopeCore — 记忆写入作用域与 global 开关判定（纯函数）
 *
 * global 记忆库默认关闭：只有 mnemopi 后端、bank 作用域非 per-project（存在跨项目可见的共享 bank）
 * 且用户显式打开 memory.globalScope 后，写入才允许 scope: global；
 * per-project 作用域下拒收 global，避免写入永远召回不到的孤立记忆。
 */
import type { MemoryBackendId } from './memoryBackendTypes';

/** 记忆写入作用域 */
export type MemoryWriteScope = 'project' | 'global';

/** mnemopi bank 作用域模式 */
export type MnemopiScoping = 'global' | 'per-project' | 'per-project-tagged';

/** 读取 flat key 或嵌套 memory.<key> 字符串设置 */
function readSettingString(
  settings: Record<string, unknown> | undefined,
  flatKey: string,
  nestedKey: string,
): string | null {
  const flat = settings?.[flatKey];
  if (typeof flat === 'string' && flat.trim()) {
    return flat.trim();
  }
  const nested = (settings?.memory as Record<string, unknown> | undefined)?.[nestedKey];
  return typeof nested === 'string' && nested.trim() ? nested.trim() : null;
}

/** 读取 flat key 或嵌套 memory.<key> 布尔设置（缺省 false） */
function readSettingBoolean(
  settings: Record<string, unknown> | undefined,
  flatKey: string,
  nestedKey: string,
): boolean {
  const flat = settings?.[flatKey];
  if (typeof flat === 'boolean') {
    return flat;
  }
  const nested = (settings?.memory as Record<string, unknown> | undefined)?.[nestedKey];
  return nested === true;
}

/** 读取记忆后端 id（兼容 flat key 与 memory 嵌套；未知回落 off） */
export function readMemoryBackendId(settings: Record<string, unknown> | undefined): MemoryBackendId {
  const raw = readSettingString(settings, 'memory.backend', 'backend') ?? '';
  if (raw === 'local' || raw === 'mnemopi' || raw === 'off') {
    return raw;
  }
  return 'off';
}

/** 是否显式打开 global 记忆库（默认关闭） */
export function readMemoryGlobalScopeEnabled(settings: Record<string, unknown> | undefined): boolean {
  return readSettingBoolean(settings, 'memory.globalScope', 'globalScope');
}

/** 读取 mnemopi bank 作用域（非法值回落 per-project） */
export function readMnemopiScoping(settings: Record<string, unknown> | undefined): MnemopiScoping {
  const raw = readSettingString(settings, 'memory.mnemopiScoping', 'mnemopiScoping');
  if (raw === 'global' || raw === 'per-project-tagged') {
    return raw;
  }
  return 'per-project';
}

/** 当前设置下是否存在跨项目可见的 global 记忆库 */
export function isGlobalMemoryScopeAvailable(settings: Record<string, unknown> | undefined): boolean {
  if (readMemoryBackendId(settings) !== 'mnemopi') {
    return false;
  }
  if (!readMemoryGlobalScopeEnabled(settings)) {
    return false;
  }
  return readMnemopiScoping(settings) !== 'per-project';
}

/** 写入作用域判定结果 */
export type MemoryWriteScopeResolution =
  | { ok: true; scope: MemoryWriteScope }
  | { ok: false; error: 'global-scope-disabled' | 'global-scope-unavailable' };

/**
 * 解析本次写入实际落点作用域（写入门控）。
 * @param input 设置快照与调用方请求的作用域
 * @returns 放行作用域或错误码
 */
export function resolveMemoryWriteScope(input: {
  settings: Record<string, unknown> | undefined;
  requested?: MemoryWriteScope;
}): MemoryWriteScopeResolution {
  const requested: MemoryWriteScope = input.requested ?? 'project';
  if (requested === 'project') {
    return { ok: true, scope: 'project' };
  }
  if (isGlobalMemoryScopeAvailable(input.settings)) {
    return { ok: true, scope: 'global' };
  }
  // info 区分「后端/作用域缺少全局落点」与「能力就绪但开关未打开」
  const backendHasGlobal =
    readMemoryBackendId(input.settings) === 'mnemopi' &&
    readMnemopiScoping(input.settings) !== 'per-project';
  return { ok: false, error: backendHasGlobal ? 'global-scope-disabled' : 'global-scope-unavailable' };
}
