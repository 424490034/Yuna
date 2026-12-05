/**
 * prompt 上下文设置读取（额外上下文文件 / 额外工作区目录）。
 *
 * 读全局持久化快照并归一；工作区覆盖层暂不参与（这两项当前以全局配置为准），
 * 读取失败一律降级为空，避免阻断装配。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import {
  normalizeContextFilesExtra,
  normalizeWorkspaceAdditionalDirectories,
} from '../../prompt/promptSettingsCatalog';

/** prompt 上下文设置快照 */
export interface PromptContextSettings {
  /** 额外上下文指令文件（相对工作区根） */
  contextFilesExtra: readonly string[];
  /** 额外工作区目录（绝对或相对路径） */
  additionalDirectories: readonly string[];
}

/**
 * 按点分路径读取嵌套值。
 * @param source 快照对象
 * @param segments 路径段
 * @returns 命中的值；任一层缺失返回 undefined
 */
function readNested(source: Record<string, unknown>, segments: readonly string[]): unknown {
  let current: unknown = source;
  for (const segment of segments) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/**
 * 读取 prompt 上下文设置（缺失/异常一律空数组降级）。
 * @returns 归一后的设置快照
 */
export function resolvePromptContextSettings(): PromptContextSettings {
  let snapshot: Record<string, unknown> = {};
  try {
    const stored = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      snapshot = stored as Record<string, unknown>;
    }
  } catch {
    snapshot = {};
  }
  return {
    contextFilesExtra: normalizeContextFilesExtra(readNested(snapshot, ['contextFiles', 'extra'])),
    additionalDirectories: normalizeWorkspaceAdditionalDirectories(
      readNested(snapshot, ['workspace', 'additionalDirectories']),
    ),
  };
}
