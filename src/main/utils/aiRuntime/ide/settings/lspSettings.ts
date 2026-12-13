// info yuna settings lsp 段：8 项会话设置 + servers 映射（直传覆盖层，形状与内核 ServerConfig 字段同名）
// info 存储位置：ide-yuna-settings electron-store 的 lsp 域（实时读取，用户/会话层写入即刻生效）

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { lookupSetting, type SettingDefinition } from './settingsRegistryCore';

/** yuna LSP 服务器配置（内核 ServerConfig 可直传字段子集，字段同名） */
export interface YunaLspServerConfig {
  /** 服务器启动命令 */
  command: string;
  /** 命令参数 */
  args?: string[];
  /** 服务文件扩展名 */
  fileTypes?: string[];
  /** 语言 id（缺省按扩展名推断） */
  languageId?: string;
  /** 项目根标记（root 目录存在才启用该服务器） */
  rootMarkers?: string[];
  /** initialize initializationOptions */
  initOptions?: unknown;
  /** workspace/didChangeConfiguration settings */
  settings?: unknown;
  /** 停用标记 */
  disabled?: boolean;
  /** 预热超时（毫秒） */
  warmupTimeoutMs?: number;
  /** linter 类服务器（不参与类型智能，格式化优先） */
  isLinter?: boolean;
  /** 单服务器请求超时（毫秒；缺省取全局 lsp.requestTimeout） */
  requestTimeoutMs?: number;
}

/** yuna settings lsp 段完整形状 */
export interface YunaLspSettings {
  /** 内核总开关 */
  enabled: boolean;
  /** 懒启动 */
  lazy: boolean;
  /** 共享语言服务器（mux 客户端） */
  shared: boolean;
  /** 写后格式化 */
  formatOnWrite: boolean;
  /** 写后诊断 */
  diagnosticsOnWrite: boolean;
  /** 编辑后诊断 */
  diagnosticsOnEdit: boolean;
  /** 诊断去重 */
  diagnosticsDeduplicate: boolean;
  /** 工作区诊断（file="*"）开关；仅操作者层可设，项目不可覆写 */
  workspaceDiagnostics: boolean;
  /** 请求超时（秒） */
  requestTimeout: number;
  /** 自定义服务器映射（同名覆盖内核 LSP 缺省） */
  servers: Record<string, YunaLspServerConfig>;
}

/** 默认值（内核 LSP 设置缺省） */
export const YUNA_LSP_DEFAULTS: YunaLspSettings = {
  enabled: true,
  lazy: true,
  shared: true,
  formatOnWrite: false,
  diagnosticsOnWrite: true,
  diagnosticsOnEdit: false,
  diagnosticsDeduplicate: true,
  workspaceDiagnostics: true,
  requestTimeout: 10,
  servers: {},
};

/** 请求超时白名单（秒） */
const REQUEST_TIMEOUT_ALLOWED: readonly number[] = [10, 20, 30, 60, 120, 300];

/** 判定服务器条目形状合法（command 必填且为字符串） */
export function validateYunaLspServerEntry(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { command?: unknown };
  return typeof candidate.command === 'string' && candidate.command.length > 0;
}

/** 归一化服务器条目（数组字段强制数组；非法条目返回 null） */
function normalizeServerEntry(name: string, value: unknown): [string, YunaLspServerConfig] | null {
  if (typeof name !== 'string' || name.length === 0 || !validateYunaLspServerEntry(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const config: YunaLspServerConfig = { command: raw.command as string };
  // info 数组字段非数组时归一为空数组（宽松容错，不剔除条目）
  config.args = Array.isArray(raw.args) ? (raw.args as string[]) : undefined;
  config.fileTypes = Array.isArray(raw.fileTypes) ? (raw.fileTypes as string[]) : [];
  config.rootMarkers = Array.isArray(raw.rootMarkers) ? (raw.rootMarkers as string[]) : [];
  if (typeof raw.languageId === 'string') config.languageId = raw.languageId;
  if (typeof raw.disabled === 'boolean') config.disabled = raw.disabled;
  if (typeof raw.warmupTimeoutMs === 'number') config.warmupTimeoutMs = raw.warmupTimeoutMs;
  if (typeof raw.requestTimeoutMs === 'number' && raw.requestTimeoutMs > 0) {
    config.requestTimeoutMs = raw.requestTimeoutMs;
  }
  if (typeof raw.isLinter === 'boolean') config.isLinter = raw.isLinter;
  if (raw.initOptions !== undefined) config.initOptions = raw.initOptions;
  if (raw.settings !== undefined) config.settings = raw.settings;
  return [name, config];
}

/** 归一化 servers 映射（非法条目剔除） */
function normalizeServers(value: unknown): Record<string, YunaLspServerConfig> {
  if (typeof value !== 'object' || value === null) return {};
  const out: Record<string, YunaLspServerConfig> = {};
  for (const [name, entry] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeServerEntry(name, entry);
    if (normalized) out[normalized[0]] = normalized[1];
  }
  return out;
}

/** 读取 ide-yuna-settings store 的 lsp 域快照（缺失/非法时返回空对象；实时读取即刻生效） */
function readLspStoreDomain(): Record<string, unknown> {
  try {
    const stored = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as Record<string, unknown> | undefined;
    const domain = stored?.lsp;
    if (!domain || typeof domain !== 'object' || Array.isArray(domain)) {
      return {};
    }
    return domain as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** 从分层设置读取值（store lsp 域优先；注册表未接线时回落 default，测试可注入 overrides） */
function readSettingValue(id: string): unknown {
  const storeValue = readLspStoreDomain()[id.replace(/^lsp\./, '')];
  if (storeValue !== undefined) {
    return storeValue;
  }
  return lookupSetting(id)?.default;
}

/** 解析生效 lsp 设置：注册表值宽松归一合并到默认值（非法字段回落默认，不抛错） */
export function resolveYunaLspSettings(
  overrides?: Partial<Record<keyof YunaLspSettings, unknown>>,
): YunaLspSettings {
  const merged: YunaLspSettings = { ...YUNA_LSP_DEFAULTS, servers: {} };
  // info 读取器按注册表 default 取值（分层设置经 registry default 注入；此处保持形状归一）
  for (const key of [
    'enabled',
    'lazy',
    'shared',
    'formatOnWrite',
    'diagnosticsOnWrite',
    'diagnosticsOnEdit',
    'diagnosticsDeduplicate',
    'workspaceDiagnostics',
  ] as const) {
    const value = overrides?.[key] ?? readSettingValue(`lsp.${key}`);
    if (typeof value === 'boolean') {
      merged[key] = value;
    }
  }
  const timeout = overrides?.requestTimeout ?? readSettingValue('lsp.requestTimeout');
  if (typeof timeout === 'number' && REQUEST_TIMEOUT_ALLOWED.includes(timeout)) {
    merged.requestTimeout = timeout;
  }
  const servers = overrides?.servers ?? readSettingValue('lsp.servers');
  merged.servers = normalizeServers(servers);
  return merged;
}

/** 注册 lsp 段设置定义（幂等；经 defaultSettingsCatalogCore 装配调用） */
export function lspSettingDefinitions(): readonly SettingDefinition[] {
  return [
    { id: 'lsp.enabled', type: 'boolean', default: true, description: '内核 LSP 总开关' },
    { id: 'lsp.lazy', type: 'boolean', default: true, description: '语言服务器懒启动（首次使用才拉起）' },
    { id: 'lsp.shared', type: 'boolean', default: true, description: '共享语言服务器（多会话复用实例）' },
    { id: 'lsp.formatOnWrite', type: 'boolean', default: false, description: '写后 LSP 格式化' },
    { id: 'lsp.diagnosticsOnWrite', type: 'boolean', default: true, description: '写后 LSP 诊断回注' },
    { id: 'lsp.diagnosticsOnEdit', type: 'boolean', default: false, description: '编辑后 LSP 诊断回注' },
    { id: 'lsp.diagnosticsDeduplicate', type: 'boolean', default: true, description: '延迟诊断去重' },
    // info 工作区诊断安全门：仅操作者层可设，项目配置不可覆写
    { id: 'lsp.workspaceDiagnostics', type: 'boolean', default: true, description: '允许 file="*" 运行项目检查器（仅操作者层可设）' },
    {
      id: 'lsp.requestTimeout',
      type: 'number',
      default: 10,
      description: 'LSP 请求超时（秒，10/20/30/60/120/300）',
      validate: (value) => {
        if (typeof value !== 'number' || !REQUEST_TIMEOUT_ALLOWED.includes(value)) {
          throw new Error(`expected one of ${REQUEST_TIMEOUT_ALLOWED.join(', ')}`);
        }
      },
    },
    { id: 'lsp.servers', type: 'record', default: {}, description: '自定义 LSP 服务器映射（同名覆盖内置默认）' },
  ];
}
