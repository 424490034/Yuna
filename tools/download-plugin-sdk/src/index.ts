/** 插件钩子名称 */
export type PluginHookName =
  | 'beforeCreate'
  | 'beforeFinalize'
  | 'afterComplete'
  | 'onError';

/** 插件能力名称 */
export type PluginPermission =
  | 'log'
  | 'app'
  | 'i18n'
  | 'storage'
  | 'metadata'
  | 'notify'
  | 'http'
  | 'crypto'
  | 'ffmpeg'
  | 'fs.storage.read'
  | 'fs.storage.write'
  | 'secret.read'
  | 'secret.write';

/** 插件配置字段 */
export interface PluginConfigField {
  /** 配置键 */
  key: string;
  /** 显示名称 */
  label: string;
  /** 字段类型 */
  type: 'string' | 'number' | 'boolean' | 'text' | 'select';
  /** 默认值 */
  default?: string | number | boolean;
  /** 下拉选项 */
  options?: Array<{ label: string; value: string | number | boolean }>;
  /** 说明 */
  description?: string;
}

/** JSON Schema 子集 */
export interface PluginJsonSchema {
  /** 类型 */
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  /** 属性 */
  properties?: Record<string, PluginJsonSchema>;
  /** 必填 */
  required?: string[];
  /** 数组项 */
  items?: PluginJsonSchema;
  /** 额外属性 */
  additionalProperties?: boolean;
  /** 枚举 */
  enum?: Array<string | number | boolean | null>;
  /** 最小值 */
  minimum?: number;
  /** 最大值 */
  maximum?: number;
  /** 最小长度 */
  minLength?: number;
  /** 最大长度 */
  maxLength?: number;
}

/** 插件命令 */
export interface PluginCommand {
  /** 命令标识 */
  id: string;
  /** 标题 */
  title: string;
  /** 说明 */
  description?: string;
  /** 是否允许路由直接调用 */
  public?: boolean;
  /** 参数 schema */
  params?: PluginJsonSchema;
  /** 结果 schema */
  result?: PluginJsonSchema;
}

/** 任务操作可应用的任务状态 */
export type PluginOperationStatus =
  | 'active'
  | 'waiting'
  | 'paused'
  | 'complete'
  | 'error'
  | 'removed';

/** 插件任务操作 */
export interface PluginOperation {
  /** 操作标识 */
  id: string;
  /** 操作标题 */
  title: string;
  /** 操作说明 */
  description?: string;
  /** 关联命令标识 */
  command: string;
  /** 可应用的任务状态，缺省表示全部状态 */
  statuses?: PluginOperationStatus[];
  /** 操作参数约束（对象子集） */
  params?: PluginJsonSchema;
}

/** 任务快照 */
export interface PluginTaskSnapshot {
  /** 任务标识 */
  gid: string;
  /** 任务名称 */
  name: string;
  /** 任务状态 */
  status: string;
  /** 保存目录 */
  dir: string;
  /** 文件路径 */
  filePath: string;
  /** BT InfoHash，无则为空字符串 */
  infoHash: string;
  /** 总字节数 */
  totalLength: number;
  /** 已完成字节数 */
  completedLength: number;
  /** 错误码 */
  errorCode: string;
  /** 错误信息 */
  errorMessage: string;
  /** 创建时间 */
  createdAt: number;
}

/** 任务操作执行载荷 */
export interface PluginOperationPayload {
  /** 任务快照 */
  task: PluginTaskSnapshot;
  /** 操作参数 */
  params: Record<string, string | number | boolean>;
}

/** 插件规则 */
export interface PluginRule {
  /** 规则标识 */
  id: string;
  /** 规则类型 */
  type: 'urlRewrite' | 'filenameTemplate';
  /** 匹配方式 */
  match?: { type: 'prefix' | 'host' | 'regex'; value: string };
  /** 文件名模板 */
  template?: string;
  /** URL 替换值 */
  replacement?: string;
}

/** 插件清单 */
export interface PluginManifest {
  /** 清单版本 */
  apiVersion: 2;
  /** 插件标识 */
  id: string;
  /** 名称 */
  name: string;
  /** 版本 */
  version: string;
  /** 描述 */
  description?: string;
  /** 作者 */
  author?: string;
  /** 是否内置 */
  builtin?: false;
  /** 是否启用 */
  enabled?: boolean;
  /** 钩子 */
  hooks: PluginHookName[];
  /** 必需能力 */
  permissions: PluginPermission[];
  /** 可选能力 */
  optionalPermissions?: PluginPermission[];
  /** 配置 */
  config?: PluginConfigField[];
  /** 宿主版本范围 */
  engines?: { yuna: string };
  /** HTTP 白名单 */
  hostPermissions?: string[];
  /** 声明式规则 */
  rules?: PluginRule[];
  /** 脚本入口 */
  main?: string;
  /** 命令 */
  commands?: PluginCommand[];
  /** 任务操作 */
  operations?: PluginOperation[];
}

/** 钩子请求 */
export interface PluginHookRequest {
  /** 下载地址 */
  uris?: string[];
  /** 输出文件名 */
  outs?: string;
  /** 保存目录 */
  saveDir?: string;
  /** aria2 选项 */
  options?: Record<string, string>;
  /** 请求头 */
  headers?: Record<string, string>;
  /** 文件路径 */
  filePath?: string;
  /** 任务快照 */
  task?: Record<string, unknown>;
  /** 错误信息 */
  error?: { code?: string; message?: string };
}

/** 钩子返回 */
export interface PluginHookResult {
  /** 下载地址 */
  uris?: string[];
  /** 输出文件名 */
  outs?: string;
  /** 保存目录 */
  saveDir?: string;
  /** aria2 选项 */
  options?: Record<string, string>;
  /** 请求头 */
  headers?: Record<string, string>;
  /** 文件路径 */
  filePath?: string;
}

/** 钩子处理器 */
export type PluginHookHandler = (
  request: PluginHookRequest,
) => PluginHookResult | void | Promise<PluginHookResult | void>;

/** 命令处理器 */
export type PluginCommandHandler = (
  payload: unknown,
) => unknown | Promise<unknown>;

/** 宿主存储 */
export interface YunaStorage {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
  delete(key: string): void;
  getAll(): Record<string, unknown>;
}

/** 宿主 API */
export interface YunaApi {
  /** API 版本 */
  version: '1';
  /** 插件配置 */
  config: Record<string, unknown>;
  /** 日志 */
  log: {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
  };
  /** 宿主存储 */
  storage: YunaStorage;
  /** 钩子注册 */
  hooks: {
    register(name: PluginHookName, handler: PluginHookHandler): void;
  };
  /** 命令注册 */
  commands: {
    register(id: string, handler: PluginCommandHandler): void;
  };
  /** 注册钩子（别名） */
  registerHook(name: PluginHookName, handler: PluginHookHandler): void;
  /** 注册钩子（别名） */
  on(name: PluginHookName, handler: PluginHookHandler): void;
}

/** 插件定义 */
export interface PluginDefinition {
  /** 钩子 */
  hooks?: Partial<Record<PluginHookName, PluginHookHandler>>;
  /** 命令 */
  commands?: Record<string, PluginCommandHandler>;
}

/** 获取宿主 API */
export const getYuna = (): YunaApi => {
  const api = (globalThis as { yuna?: YunaApi }).yuna;
  if (!api) {
    throw new Error('Yuna 宿主 API 不可用，插件脚本必须在宿主沙箱内执行');
  }
  return api;
};

/**
 * 定义插件并注册钩子/命令
 * @param definition 插件定义
 * @returns 插件定义
 */
export const definePlugin = <T extends PluginDefinition>(
  definition: T,
): T => {
  const yuna = getYuna();
  for (const [name, handler] of Object.entries(definition.hooks ?? {})) {
    if (handler) {
      yuna.registerHook(name as PluginHookName, handler);
    }
  }
  for (const [id, handler] of Object.entries(definition.commands ?? {})) {
    yuna.commands.register(id, handler);
  }
  return definition;
};

/**
 * 定义插件清单默认值
 * @param manifest 清单
 * @returns 带默认值的清单
 */
export const defineManifest = <T extends Omit<PluginManifest, 'apiVersion'>>(
  manifest: T,
): T & Pick<PluginManifest, 'apiVersion' | 'builtin' | 'enabled'> => ({
  apiVersion: 2,
  builtin: false,
  enabled: true,
  ...manifest,
});
