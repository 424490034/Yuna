// info 设置作用域公共类型：文件层快照、路径作用域与解析结果
import type { SettingHandle } from './settingsRegistryCore';

// info 设置值来源层（优先级由低到高：default < user < project < path；env 最高）
export type SettingsValueSource = 'default' | 'user' | 'project' | 'path' | 'env';

// info 单条路径作用域：命中前缀 + 该作用域覆盖的设置值
export interface SettingsPathScope {
  // info 命中前缀列表（加载后统一为绝对路径）
  readonly paths: readonly string[];
  // info 用户原始路径写法（写回时保留；缺省回落到 paths）
  readonly rawPaths?: readonly string[];
  // info 设置值映射（点分 id → 原始值）
  readonly values: Readonly<Record<string, unknown>>;
}

// info 设置文件三层快照：用户、项目、路径作用域
export interface SettingsFileLayers {
  // info 用户层（全局设置文件）
  readonly user: Readonly<Record<string, unknown>>;
  // info 项目层（工作区设置文件）
  readonly project: Readonly<Record<string, unknown>>;
  // info 路径作用域条目（按工作区路径前缀命中）
  readonly scopes: readonly SettingsPathScope[];
}

// info 单个设置项的分层解析结果
export interface ResolvedScopedSetting {
  // info 是否有任一层提供了合法值
  readonly matched: boolean;
  // info 生效值（未命中时为默认值）
  readonly value: unknown;
  // info 生效来源层
  readonly provenance: SettingsValueSource;
}

// info 解析输入：句柄 + 工作目录 + 平台 + 层快照
export interface ResolveScopedSettingInput {
  // info 设置项句柄
  handle: SettingHandle;
  // info 调用方工作目录
  cwd: string;
  // info 平台（决定路径大小写与分隔符归一）
  platform: NodeJS.Platform;
  // info 层快照
  layers: SettingsFileLayers;
  // info 告警接收器（缺省用进程级去重接收器）
  warn?: SettingsWarnSink;
  // info 命令值解析器（缺省由作用域值适配器执行）
  resolveCommand?: (value: string) => Promise<string | undefined>;
  // info 环境变量（缺省取进程环境）
  env?: NodeJS.ProcessEnv;
}

// info 告警接收器：同一告警只输出一次
export interface SettingsWarnSink {
  // info 记录并输出告警
  warn(message: string): void;
  // info 已输出的告警列表
  warnings(): readonly string[];
}
