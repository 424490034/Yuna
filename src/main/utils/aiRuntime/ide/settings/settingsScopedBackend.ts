// info 项目设置落盘后端：异步读取、原子替换与按文件串行写入
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { SettingHandle } from './settingsRegistryCore';
import { writeAtomicFile } from './settingsScopedAtomicFile';
import {
  parseProjectSettingsFile,
  resolveScopePath,
  scopePathsKey,
  serializeProjectSettingsRoot,
} from './settingsScopedFileCore';
import type { SettingsFileLayers, SettingsPathScope } from './settingsScopeTypes';

// info 项目设置文件相对路径
export const PROJECT_SETTINGS_RELATIVE_PATH = '.yuna/settings.json';

// info 读取输入
export interface ReadScopedSettingsInput {
  // info 工作区根目录
  readonly workspaceRoot: string;
  // info 平台（缺省取进程平台）
  readonly platform?: NodeJS.Platform;
  // info 用户层读取器（缺省空层）
  readonly readUserLayer?: () => Record<string, unknown>;
  // info 告警回调
  readonly warn?: (message: string) => void;
}

// info 项目层写入输入
export interface WriteProjectSettingInput {
  // info 工作区根目录
  readonly workspaceRoot: string;
  // info 设置句柄
  readonly handle: SettingHandle;
  // info 新值
  readonly value: unknown;
}

// info 路径作用域写入输入
export interface WritePathScopedSettingInput extends WriteProjectSettingInput {
  // info 命中路径（相对路径按工作区根展开）
  readonly paths: readonly string[];
  // info 平台（缺省取进程平台）
  readonly platform?: NodeJS.Platform;
}

// info 按文件路径串行写入队列
const writeQueues = new Map<string, Promise<void>>();

// info 项目设置文件绝对路径
export function projectSettingsFilePath(workspaceRoot: string): string {
  return path.join(workspaceRoot, ...PROJECT_SETTINGS_RELATIVE_PATH.split('/'));
}

// info 是否为文件不存在错误
function isEnoent(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

// info 读取文件原文；不存在返回 null，其它错误告警后返回 null
async function readText(file: string, warn?: (message: string) => void): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if (!isEnoent(error)) {
      warn?.(`读取项目设置文件失败：${error instanceof Error ? error.message : String(error)}`);
    }
    return null;
  }
}

// info 解析文件根对象（用于保留未知顶层键）
function parseRoot(text: string | null): Record<string, unknown> {
  if (text === null) {
    return {};
  }
  try {
    const root = JSON.parse(text) as unknown;
    return typeof root === 'object' && root !== null && !Array.isArray(root)
      ? (root as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

// info 按文件串行执行写任务
function enqueueWrite(file: string, task: () => Promise<void>): Promise<void> {
  const previous = writeQueues.get(file) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  writeQueues.set(file, next);
  return next.finally(() => {
    if (writeQueues.get(file) === next) {
      writeQueues.delete(file);
    }
  });
}

// info 读取三层快照（用户层由调用方注入，项目层与作用域来自磁盘）
export async function readScopedSettingsLayers(input: ReadScopedSettingsInput): Promise<SettingsFileLayers> {
  const platform = input.platform ?? process.platform;
  const text = await readText(projectSettingsFilePath(input.workspaceRoot), input.warn);
  const parsed =
    text === null
      ? { project: {}, scopes: [] }
      : parseProjectSettingsFile({ text, workspaceRoot: input.workspaceRoot, platform, warn: input.warn });
  return {
    user: input.readUserLayer?.() ?? {},
    project: parsed.project,
    scopes: parsed.scopes,
  };
}

// info 在项目文件中执行一次读改写（保留未知顶层键与既有作用域）
async function mutateProjectFile(input: {
  // info 工作区根目录
  readonly workspaceRoot: string;
  // info 平台
  readonly platform: NodeJS.Platform;
  // info 变更函数
  readonly mutate: (current: {
    readonly project: Record<string, unknown>;
    readonly scopes: readonly SettingsPathScope[];
  }) => { project: Record<string, unknown>; scopes: SettingsPathScope[] };
}): Promise<void> {
  const file = projectSettingsFilePath(input.workspaceRoot);
  await enqueueWrite(file, async () => {
    const text = await readText(file);
    const root = parseRoot(text);
    const parsed =
      text === null
        ? { project: {}, scopes: [] }
        : parseProjectSettingsFile({ text, workspaceRoot: input.workspaceRoot, platform: input.platform });
    const next = input.mutate(parsed);
    await writeAtomicFile(
      file,
      serializeProjectSettingsRoot({ root, project: next.project, scopes: next.scopes }),
    );
  });
}

// info 写入项目层单项设置
export async function writeProjectSettingToDisk(input: WriteProjectSettingInput): Promise<void> {
  await mutateProjectFile({
    workspaceRoot: input.workspaceRoot,
    platform: process.platform,
    mutate: (current) => ({
      project: { ...current.project, [input.handle.id]: input.value },
      scopes: [...current.scopes],
    }),
  });
}

// info 写入路径作用域单项设置（同路径列表合并，否则新增条目）
export async function writePathScopedSettingToDisk(input: WritePathScopedSettingInput): Promise<void> {
  const platform = input.platform ?? process.platform;
  const rawPaths = [...input.paths];
  const paths = rawPaths.map((value) => resolveScopePath({ value, workspaceRoot: input.workspaceRoot, platform }));
  const scopeKey = scopePathsKey(paths, platform);
  await mutateProjectFile({
    workspaceRoot: input.workspaceRoot,
    platform,
    mutate: (current) => {
      let merged: SettingsPathScope | undefined;
      const scopes: SettingsPathScope[] = [];
      for (const scope of current.scopes) {
        if (scopePathsKey(scope.paths, platform) !== scopeKey) {
          scopes.push(scope);
          continue;
        }
        merged = merged
          ? {
              paths: merged.paths,
              rawPaths: merged.rawPaths,
              values: { ...merged.values, ...scope.values },
            }
          : {
              paths: scope.paths,
              rawPaths: scope.rawPaths,
              values: { ...scope.values },
            };
      }
      if (merged) {
        scopes.push({ ...merged, values: { ...merged.values, [input.handle.id]: input.value } });
      } else {
        scopes.push({ paths, rawPaths, values: { [input.handle.id]: input.value } });
      }
      return { project: { ...current.project }, scopes };
    },
  });
}

// info 清空写入队列（测试用）
export function clearScopedSettingsWriteQueueForTests(): void {
  writeQueues.clear();
}
