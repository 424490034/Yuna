/**
 * prompt 上下文设置读取（额外上下文文件 / 额外工作区目录）。
 *
 * 读全局持久化快照并归一；提供工作区根时叠加项目层覆盖（contextFiles.extra 取替换、
 * additionalDirectories 取追加去重）。读取失败一律降级为空，避免阻断装配。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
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
 * 读取工作区项目层设置（`.yuna/settings.json` 的 settings 映射；缺失/损坏返回空对象）。
 * @param workspaceRoot 工作区根目录
 * @returns 点分 id 的项目层设置映射
 */
function readWorkspaceProjectLayer(workspaceRoot: string): Record<string, unknown> {
  try {
    const file = path.join(workspaceRoot, '.yuna', 'settings.json');
    const text = fs.readFileSync(file, 'utf8');
    const root: unknown = JSON.parse(text);
    if (!root || typeof root !== 'object' || Array.isArray(root)) {
      return {};
    }
    const settings = (root as Record<string, unknown>).settings;
    return settings && typeof settings === 'object' && !Array.isArray(settings)
      ? (settings as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * 读取 prompt 上下文设置（缺失/异常一律空数组降级）。
 * @param workspaceRoot 可选工作区根；提供时叠加项目层覆盖
 * @returns 归一后的设置快照
 */
export function resolvePromptContextSettings(
  workspaceRoot?: string | null,
): PromptContextSettings {
  let snapshot: Record<string, unknown> = {};
  try {
    const stored = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      snapshot = stored as Record<string, unknown>;
    }
  } catch {
    snapshot = {};
  }
  const globalExtra = normalizeContextFilesExtra(readNested(snapshot, ['contextFiles', 'extra']));
  const globalDirs = normalizeWorkspaceAdditionalDirectories(
    readNested(snapshot, ['workspace', 'additionalDirectories']),
  );
  if (!workspaceRoot) {
    return { contextFilesExtra: globalExtra, additionalDirectories: globalDirs };
  }
  const project = readWorkspaceProjectLayer(workspaceRoot);
  // info contextFiles.extra 为替换语义：工作区层显式设置时整体覆盖全局
  const workspaceExtra = project['contextFiles.extra'];
  const contextFilesExtra =
    workspaceExtra !== undefined ? normalizeContextFilesExtra(workspaceExtra) : globalExtra;
  // info additionalDirectories 为追加语义：工作区条目并入全局并去重
  const workspaceDirs = normalizeWorkspaceAdditionalDirectories(
    project['workspace.additionalDirectories'],
  );
  const additionalDirectories =
    workspaceDirs.length > 0
      ? [...new Set([...globalDirs, ...workspaceDirs])]
      : globalDirs;
  return { contextFilesExtra, additionalDirectories };
}
