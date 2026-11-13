// info 设置保存链路作用域补丁：嵌套补丁展开为点分 id，并写入项目层或路径作用域
import { lookupSetting } from './settingsRegistryCore';
import { writeScopedSetting, type WriteScopedSettingInput } from './settingsScopedService';
import type { ScopedSettingsWriteLayer } from './settingsScopedStoreCore';

// info 补丁条目
export interface ScopedSettingsPatchEntry {
  // info 点分设置 id
  readonly id: string;
  // info 新值
  readonly value: unknown;
}

// info 作用域写入器（测试可注入）
export type ScopedSettingWriter = (input: WriteScopedSettingInput) => Promise<void>;

// info 持久化输入
export interface PersistScopedSettingsPatchInput {
  // info 工作区根目录（空值表示无工作区）
  readonly workspaceRoot: string | null;
  // info 设置补丁
  readonly patch: Readonly<Record<string, unknown>>;
  // info 目标层（项目层或路径作用域）
  readonly layer: Extract<ScopedSettingsWriteLayer, 'project' | 'path'>;
  // info 路径作用域命中路径
  readonly paths?: readonly string[];
  // info 写入器（缺省走作用域服务）
  readonly write?: ScopedSettingWriter;
}

// info 是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 递归展开补丁；已注册的记录型设置整体取值，未知命名空间继续下钻
function collectEntries(
  patch: Readonly<Record<string, unknown>>,
  prefix: string,
  output: ScopedSettingsPatchEntry[],
): void {
  for (const [key, value] of Object.entries(patch)) {
    const id = prefix ? `${prefix}.${key}` : key;
    if (value === undefined || value === null) {
      continue;
    }
    if (lookupSetting(id)) {
      output.push({ id, value });
      continue;
    }
    if (isRecord(value)) {
      collectEntries(value, id, output);
    }
  }
}

// info 收集补丁中已注册的设置项（未知键与非叶子命名空间跳过）
export function collectScopedSettingsPatchEntries(
  patch: Readonly<Record<string, unknown>>,
): ScopedSettingsPatchEntry[] {
  const entries: ScopedSettingsPatchEntry[] = [];
  collectEntries(patch, '', entries);
  return entries;
}

// info 将补丁写入指定作用域层
export async function persistScopedSettingsPatch(input: PersistScopedSettingsPatchInput): Promise<void> {
  if (!input.workspaceRoot) {
    return;
  }
  const writer = input.write ?? writeScopedSetting;
  for (const entry of collectScopedSettingsPatchEntries(input.patch)) {
    const handle = lookupSetting(entry.id);
    if (!handle) {
      continue;
    }
    await writer({
      handle,
      value: entry.value,
      workspaceRoot: input.workspaceRoot,
      layer: input.layer,
      ...(input.layer === 'path' ? { paths: input.paths ?? [] } : {}),
    });
  }
}
