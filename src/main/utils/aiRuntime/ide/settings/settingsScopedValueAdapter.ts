// info 作用域设置值适配器：统一转调既有设置值守卫与命令值解析，避免重复实现
import type { SettingHandle } from './settingsRegistryCore';
import { isCommandSettingValue } from './settingsCommandSpecCore';
import { resolveSettingCommandValue } from './settingsCommandValueCore';
import { tryPrepareSettingValue, type PreparedSettingValue } from './settingsValueGuardCore';

// info 归一化与校验结果（沿用守卫模块的结果类型）
export type PreparedScopedValue = PreparedSettingValue;

// info 命令值解析器
export type ScopedCommandResolver = (value: string) => Promise<string | undefined>;

// info 归一化 + 自定义校验 + 类型校验（转调设置值守卫）
export function prepareScopedSettingValue(handle: SettingHandle, raw: unknown): PreparedScopedValue {
  return tryPrepareSettingValue(handle.definition, raw);
}

// info 判断是否为命令值（转调命令值规格模块）
export function isScopedCommandValue(value: unknown): value is string {
  return isCommandSettingValue(value);
}

// info 执行命令值（转调命令值解析模块，带缓存、退避与白名单校验）
export async function resolveScopedCommandValue(value: string): Promise<string | undefined> {
  return await resolveSettingCommandValue(value);
}
