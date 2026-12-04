// info 设置来源解析：按用户 < 项目 < 路径（就近覆盖）返回各键生效值与来源层
import { selectMatchingPathScopes } from './settingsScopeMatchCore';
import type { SettingsFileLayers, SettingsValueSource } from './settingsScopeTypes';

// info 单键来源结果
export interface SettingsProvenanceEntry {
  // info 生效值（无来源且无默认值时为空）
  readonly value: unknown;
  // info 生效来源层
  readonly provenance: SettingsValueSource;
}

// info 环境变量读取结果
export interface SettingsProvenanceEnvHit {
  // info 是否命中环境变量
  readonly hit: boolean;
  // info 解析后的环境变量值
  readonly value?: unknown;
}

// info 环境变量适配器（由调用方按设置注册表提供）
export interface SettingsProvenanceEnv {
  // info 读取指定键的环境变量值
  read(key: string): SettingsProvenanceEnvHit;
  // info 环境变量是否让位于已配置的持久层值（fallback 语义）
  yieldsToConfigured(key: string, configured: unknown): boolean;
}

// info 单键解析输入
export interface ResolveSettingProvenanceInput {
  // info 点分设置键
  readonly key: string;
  // info 分层快照
  readonly layers: SettingsFileLayers;
  // info 调用方工作目录
  readonly cwd: string;
  // info 平台（决定路径大小写与分隔符归一）
  readonly platform: NodeJS.Platform;
  // info 环境变量适配器（缺省不支持 env 来源）
  readonly env?: SettingsProvenanceEnv;
  // info 默认值提供器（缺省无默认值）
  readonly defaultFor?: (key: string) => unknown;
}

// info 批量解析输入
export interface ResolveSettingsProvenanceInput {
  // info 待解析的点分键
  readonly keys: readonly string[];
  // info 分层快照
  readonly layers: SettingsFileLayers;
  // info 调用方工作目录
  readonly cwd: string;
  // info 平台
  readonly platform: NodeJS.Platform;
  // info 环境变量适配器
  readonly env?: SettingsProvenanceEnv;
  // info 默认值提供器
  readonly defaultFor?: (key: string) => unknown;
}

// info 判定普通对象（排除数组与 null）
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// info 读取层内键值（undefined / null 视为未配置）
function readLayerValue(
  values: Readonly<Record<string, unknown>>,
  key: string,
): { hit: boolean; value?: unknown } {
  const value = values[key];
  return value === undefined || value === null ? { hit: false } : { hit: true, value };
}

/**
 * 展开设置快照为点分映射。
 * 普通对象节点同时保留自身键并继续下钻（记录型设置键可直接命中），数组作为终值。
 */
export function flattenSettingsSnapshot(root: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  const walk = (value: Readonly<Record<string, unknown>>, prefix: string): void => {
    for (const [key, child] of Object.entries(value)) {
      const id = prefix ? `${prefix}.${key}` : key;
      flat[id] = child;
      if (isPlainRecord(child)) {
        walk(child, id);
      }
    }
  };
  walk(root, '');
  return flat;
}

// info 解析单键来源层：路径作用域就近 → 项目 → 用户 → 默认，环境变量最后覆盖
export function resolveSettingProvenance(input: ResolveSettingProvenanceInput): SettingsProvenanceEntry {
  const matches = selectMatchingPathScopes({
    scopes: input.layers.scopes,
    cwd: input.cwd,
    platform: input.platform,
  });
  // info 命中作用域已按宽 → 窄排序，从末尾回溯即优先取最近路径
  let layered: SettingsProvenanceEntry = {
    value: input.defaultFor?.(input.key),
    provenance: 'default',
  };
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const found = readLayerValue(matches[index].scope.values, input.key);
    if (found.hit) {
      layered = { value: found.value, provenance: 'path' };
      break;
    }
  }
  if (layered.provenance === 'default') {
    const project = readLayerValue(input.layers.project, input.key);
    if (project.hit) {
      layered = { value: project.value, provenance: 'project' };
    }
  }
  if (layered.provenance === 'default') {
    const user = readLayerValue(input.layers.user, input.key);
    if (user.hit) {
      layered = { value: user.value, provenance: 'user' };
    }
  }
  // info 环境变量优先级最高；声明 fallback 时让位于已配置的持久层值
  const env = input.env?.read(input.key);
  if (
    env?.hit &&
    (layered.provenance === 'default' ||
      !input.env?.yieldsToConfigured(input.key, layered.value))
  ) {
    return { value: env.value, provenance: 'env' };
  }
  return layered;
}

// info 批量解析指定键的来源层
export function resolveSettingsProvenance(
  input: ResolveSettingsProvenanceInput,
): Record<string, SettingsProvenanceEntry> {
  const result: Record<string, SettingsProvenanceEntry> = {};
  for (const key of input.keys) {
    result[key] = resolveSettingProvenance({
      key,
      layers: input.layers,
      cwd: input.cwd,
      platform: input.platform,
      ...(input.env ? { env: input.env } : {}),
      ...(input.defaultFor ? { defaultFor: input.defaultFor } : {}),
    });
  }
  return result;
}
