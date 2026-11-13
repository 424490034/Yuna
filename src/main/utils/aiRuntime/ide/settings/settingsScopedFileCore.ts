// info 项目设置文件纯逻辑：JSON 解析隔离、作用域路径归一与稳定序列化
import * as path from 'node:path';

import { normalizeScopePath } from './settingsScopeMatchCore';
import type { SettingsPathScope } from './settingsScopeTypes';

// info 项目设置文件解析结果
export interface ParsedProjectSettings {
  // info 项目层设置映射
  readonly project: Record<string, unknown>;
  // info 路径作用域条目
  readonly scopes: SettingsPathScope[];
}

// info 解析输入
export interface ParseProjectSettingsInput {
  // info 文件原文
  readonly text: string;
  // info 工作区根目录（相对作用域以此为基准）
  readonly workspaceRoot: string;
  // info 平台（选择路径实现）
  readonly platform: NodeJS.Platform;
  // info 告警回调（坏文件隔离）
  readonly warn?: (message: string) => void;
}

// info 序列化输入
export interface SerializeProjectSettingsInput {
  // info 项目层设置映射
  readonly project: Readonly<Record<string, unknown>>;
  // info 路径作用域条目
  readonly scopes: readonly SettingsPathScope[];
}

// info 带未知顶层键的序列化输入
export interface SerializeProjectSettingsRootInput extends SerializeProjectSettingsInput {
  // info 既有顶层键（写回时保留）
  readonly root?: Readonly<Record<string, unknown>>;
}

// info 是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 取平台路径实现
function platformPath(platform: NodeJS.Platform): path.PlatformPath {
  return platform === 'win32' ? path.win32 : path.posix;
}

// info 作用域路径按工作区根展开为绝对路径
export function resolveScopePath(input: {
  // info 原始路径
  readonly value: string;
  // info 工作区根目录
  readonly workspaceRoot: string;
  // info 平台
  readonly platform: NodeJS.Platform;
}): string {
  const api = platformPath(input.platform);
  return api.normalize(api.isAbsolute(input.value) ? input.value : api.join(input.workspaceRoot, input.value));
}

// info 从条目提取路径前缀（paths 必须为数组，path 兼容单值写法）
function extractPaths(entry: Record<string, unknown>): string[] {
  if (Array.isArray(entry.paths)) {
    return entry.paths.filter((item): item is string => typeof item === 'string');
  }
  if (typeof entry.path === 'string') {
    return [entry.path];
  }
  if (Array.isArray(entry.path)) {
    return entry.path.filter((item): item is string => typeof item === 'string');
  }
  return [];
}

// info 从条目提取设置值（兼容 values / items 两种写法）
function extractValues(entry: Record<string, unknown>): Record<string, unknown> | null {
  const raw = entry.values ?? entry.items;
  return isRecord(raw) ? raw : null;
}

// info 解析路径作用域数组，过滤无法映射的条目
function parseScopes(input: ParseProjectSettingsInput, root: Record<string, unknown>): SettingsPathScope[] {
  const raw = root.pathScopes;
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    input.warn?.('项目设置 pathScopes 不是数组，已忽略该段');
    return [];
  }
  const scopes: SettingsPathScope[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    const values = extractValues(entry);
    const rawPaths = extractPaths(entry);
    const paths = rawPaths.map((value) =>
      resolveScopePath({ value, workspaceRoot: input.workspaceRoot, platform: input.platform }),
    );
    if (!values || paths.length === 0) {
      continue;
    }
    scopes.push({ paths, rawPaths, values });
  }
  return scopes;
}

// info 作用域路径比较键：按平台归一大小写与分隔符后排序拼接
export function scopePathsKey(paths: readonly string[], platform: NodeJS.Platform): string {
  return paths
    .map((item) => normalizeScopePath(item, platform))
    .sort()
    .join('\u0000');
}

// info 路径作用域条目写回形状：优先保留用户原始路径写法
export function toDiskPathScope(scope: SettingsPathScope): {
  paths: string[];
  values: Record<string, unknown>;
} {
  return {
    paths: [...(scope.rawPaths ?? scope.paths)],
    values: { ...scope.values },
  };
}

// info 解析项目设置文件；坏 JSON 返回空层并告警一次
export function parseProjectSettingsFile(input: ParseProjectSettingsInput): ParsedProjectSettings {
  let root: unknown;
  try {
    root = JSON.parse(input.text) as unknown;
  } catch {
    input.warn?.('项目设置文件不是合法 JSON，已按空配置处理');
    return { project: {}, scopes: [] };
  }
  if (!isRecord(root)) {
    input.warn?.('项目设置文件根节点不是对象，已按空配置处理');
    return { project: {}, scopes: [] };
  }
  const project = isRecord(root.settings) ? root.settings : {};
  return { project, scopes: parseScopes(input, root) };
}

// info 序列化项目设置文件（保留统一缩进、未知顶层键与尾换行）
export function serializeProjectSettingsRoot(input: SerializeProjectSettingsRootInput): string {
  return `${JSON.stringify(
    {
      ...input.root,
      settings: input.project,
      pathScopes: input.scopes.map(toDiskPathScope),
    },
    null,
    2,
  )}\n`;
}

// info 序列化项目设置文件（保留统一缩进与尾换行）
export function serializeProjectSettings(input: SerializeProjectSettingsInput): string {
  return serializeProjectSettingsRoot(input);
}
