/**
 * prompt 相关设置项注册目录（contextFiles.extra / workspace.additionalDirectories）。
 *
 * 只做声明与校验/归一，不引入 electron/store，保证可被单测与 cfg 树共享；
 * 读取消费统一走 promptSettingsResolveCore。
 */

import path from 'node:path';
import type { SettingDefinition } from '../ide/settings/settingsRegistryCore';

/** 额外上下文文件设置 id */
export const CONTEXT_FILES_EXTRA_ID = 'contextFiles.extra';

/** 额外工作区目录设置 id */
export const WORKSPACE_ADDITIONAL_DIRECTORIES_ID = 'workspace.additionalDirectories';

/** 上下文文件中禁止额外重复声明的内建文件名（已由主链路恒注入） */
const RESERVED_CONTEXT_FILE_NAMES = new Set(['agents.md', 'claude.md']);

/**
 * 判定是否为非空字符串。
 * @param value 待判定值
 * @returns 非空字符串返回 true
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * 校验单条上下文文件路径。
 * @param raw 原始条目
 * @returns 去除空白后的路径
 */
function validateContextFileEntry(raw: unknown): string {
  if (!isNonEmptyString(raw)) {
    throw new Error('contextFiles.extra 条目必须为非空字符串');
  }
  const entry = raw.trim();
  if (entry.includes('\u0000')) {
    throw new Error('contextFiles.extra 条目不得包含空字符');
  }
  if (entry === '.' || entry === '..' || entry === '/' || entry === '\\') {
    throw new Error(`contextFiles.extra 条目非法: ${entry}`);
  }
  if (path.isAbsolute(entry)) {
    throw new Error(`contextFiles.extra 仅允许相对路径: ${entry}`);
  }
  if (entry.split(/[\\/]+/).some((segment) => segment === '..')) {
    throw new Error(`contextFiles.extra 不得包含上级目录跳转: ${entry}`);
  }
  const baseName = path.basename(entry).toLowerCase();
  if (RESERVED_CONTEXT_FILE_NAMES.has(baseName)) {
    throw new Error(`contextFiles.extra 不得重复声明内建文件: ${entry}`);
  }
  return entry;
}

/**
 * 校验 contextFiles.extra 设置值。
 * @param value 设置值
 */
export function validateContextFilesExtra(value: unknown): void {
  if (!Array.isArray(value)) {
    throw new Error('contextFiles.extra 必须为字符串数组');
  }
  value.forEach((item) => validateContextFileEntry(item));
}

/**
 * 归一 contextFiles.extra（逐条校验；非法条目丢弃，写时由校验拒绝）。
 * @param value 设置值
 * @returns 去重后的合法路径列表
 */
export function normalizeContextFilesExtra(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    try {
      const entry = validateContextFileEntry(item);
      if (!seen.has(entry)) {
        seen.add(entry);
        out.push(entry);
      }
    } catch {
      // info 加载期非法条目静默丢弃，避免坏数据阻断装配
    }
  }
  return out;
}

/**
 * 校验 workspace.additionalDirectories 设置值。
 * @param value 设置值
 */
export function validateWorkspaceAdditionalDirectories(value: unknown): void {
  if (!Array.isArray(value)) {
    throw new Error('workspace.additionalDirectories 必须为字符串数组');
  }
  value.forEach((item) => {
    if (!isNonEmptyString(item)) {
      throw new Error('workspace.additionalDirectories 条目必须为非空字符串');
    }
    if (item.includes('\u0000')) {
      throw new Error('workspace.additionalDirectories 条目不得包含空字符');
    }
  });
}

/**
 * 归一 workspace.additionalDirectories（去空白、去重）。
 * @param value 设置值
 * @returns 去重后的目录列表
 */
export function normalizeWorkspaceAdditionalDirectories(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isNonEmptyString(item)) {
      continue;
    }
    const dir = item.trim();
    if (dir.includes('\u0000') || seen.has(dir)) {
      continue;
    }
    seen.add(dir);
    out.push(dir);
  }
  return out;
}

/**
 * 校验设置补丁中携带的 prompt 相关键。
 * @param patch 待写入设置补丁
 * @throws 任一相关键非法时抛出错误
 */
export function validatePromptSettingsPatch(patch: Record<string, unknown>): void {
  const contextFiles = patch.contextFiles;
  if (contextFiles && typeof contextFiles === 'object' && !Array.isArray(contextFiles)) {
    const extra = (contextFiles as Record<string, unknown>).extra;
    if (extra !== undefined) {
      validateContextFilesExtra(extra);
    }
  }
  const workspace = patch.workspace;
  if (workspace && typeof workspace === 'object' && !Array.isArray(workspace)) {
    const dirs = (workspace as Record<string, unknown>).additionalDirectories;
    if (dirs !== undefined) {
      validateWorkspaceAdditionalDirectories(dirs);
    }
  }
}

/**
 * prompt 相关设置项定义（供核心设置目录展开注册）。
 * @returns 设置定义列表
 */
export function promptSettingDefinitions(): readonly SettingDefinition[] {
  return [
    {
      id: CONTEXT_FILES_EXTRA_ID,
      type: 'array',
      default: [],
      description: '额外注入的上下文指令文件（相对工作区根）',
      validate: validateContextFilesExtra,
      normalize: normalizeContextFilesExtra,
      merge: 'replace',
      ui: {
        tab: 'prompt',
        group: 'Context',
        labelKey: 'settings.contextFilesExtra.label',
        descriptionKey: 'settings.contextFilesExtra.description',
        editor: 'json',
      },
    },
    {
      id: WORKSPACE_ADDITIONAL_DIRECTORIES_ID,
      type: 'array',
      default: [],
      description: '额外挂载的工作区目录（只读/可写由引用可编辑开关决定）',
      validate: validateWorkspaceAdditionalDirectories,
      normalize: normalizeWorkspaceAdditionalDirectories,
      merge: 'append',
      ui: {
        tab: 'prompt',
        group: 'Context',
        labelKey: 'settings.workspaceAdditionalDirectories.label',
        descriptionKey: 'settings.workspaceAdditionalDirectories.description',
        editor: 'directory-list',
      },
    },
  ];
}
