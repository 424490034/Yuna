import type { DownloadPluginTaskSnapshot } from './hookTypes';

/** 下载插件钩子名称 */
export type DownloadPluginHookName =
  | 'beforeCreate'
  | 'beforeFinalize'
  | 'afterComplete'
  | 'onError';

/** 下载插件能力名称 */
export type DownloadPluginCapabilityName =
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

/** 下载插件配置字段类型 */
export type DownloadPluginConfigFieldType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'text'
  | 'select';

/** 下载插件配置值 */
export type DownloadPluginConfigValue = string | number | boolean;

/** 下载插件配置集合 */
export type DownloadPluginConfig = Record<
  string,
  DownloadPluginConfigValue
>;

/** 下载插件配置选项 */
export interface DownloadPluginConfigOption {
  /** 选项展示文本 */
  label: string;
  /** 选项值 */
  value: string;
}

/** 下载插件规则匹配方式 */
export type DownloadPluginRuleMatchType = 'prefix' | 'host' | 'regex';

/** 下载插件规则匹配条件 */
export interface DownloadPluginRuleMatch {
  /** 匹配方式 */
  type: DownloadPluginRuleMatchType;
  /** 匹配内容 */
  value: string;
}

/** 下载插件 URL 重写规则 */
export interface DownloadPluginUrlRewriteRule {
  /** 规则标识 */
  id: string;
  /** 规则类型 */
  type: 'urlRewrite';
  /** 匹配条件 */
  match: DownloadPluginRuleMatch;
  /** 替换内容 */
  replacement: string;
}

/** 下载插件文件名模板规则 */
export interface DownloadPluginFilenameTemplateRule {
  /** 规则标识 */
  id: string;
  /** 规则类型 */
  type: 'filenameTemplate';
  /** 可选匹配条件 */
  match?: DownloadPluginRuleMatch;
  /** 文件名模板 */
  template: string;
}

/** 下载插件声明式规则 */
export type DownloadPluginDeclarativeRule =
  | DownloadPluginUrlRewriteRule
  | DownloadPluginFilenameTemplateRule;

/** 下载插件配置字段定义 */
export interface DownloadPluginConfigField {
  /** 字段键 */
  key: string;
  /** 字段标签 */
  label: string;
  /** 字段说明 */
  description: string;
  /** 字段类型 */
  type: DownloadPluginConfigFieldType;
  /** 默认值 */
  defaultValue: DownloadPluginConfigValue;
  /** 下拉选项 */
  options?: DownloadPluginConfigOption[];
  /** 数值下限 */
  min?: number;
  /** 数值上限 */
  max?: number;
  /** 输入占位提示 */
  placeholder?: string;
}

/** 下载插件命令 */
export interface DownloadPluginCommand {
  /** 命令标识 */
  id: string;
  /** 命令标题 */
  title: string;
  /** 命令说明 */
  description?: string;
}

/** 下载插件任务操作可应用的任务状态 */
export type DownloadPluginOperationStatus =
  | 'active'
  | 'waiting'
  | 'paused'
  | 'complete'
  | 'error'
  | 'removed';

/** 下载插件任务操作参数类型 */
export type DownloadPluginOperationParamType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean';

/** 下载插件任务操作参数字段 */
export interface DownloadPluginOperationParamSchema {
  /** 字段类型 */
  type: DownloadPluginOperationParamType;
  /** 字段标题 */
  title?: string;
  /** 字段说明 */
  description?: string;
  /** 枚举值 */
  enum?: Array<string | number | boolean>;
  /** 默认值 */
  default?: string | number | boolean;
  /** 数值下限 */
  minimum?: number;
  /** 数值上限 */
  maximum?: number;
  /** 字符串最小长度 */
  minLength?: number;
  /** 字符串最大长度 */
  maxLength?: number;
}

/** 下载插件任务操作参数约束 */
export interface DownloadPluginOperationParamsSchema {
  /** 固定为对象 */
  type: 'object';
  /** 参数字段 */
  properties: Record<string, DownloadPluginOperationParamSchema>;
  /** 必填字段 */
  required?: string[];
  /** 是否允许额外字段 */
  additionalProperties?: boolean;
}

/** 下载插件任务操作 */
export interface DownloadPluginOperation {
  /** 操作标识 */
  id: string;
  /** 操作标题 */
  title: string;
  /** 操作说明 */
  description?: string;
  /** 关联命令标识 */
  command: string;
  /** 可应用的任务状态，缺省表示全部状态 */
  statuses?: DownloadPluginOperationStatus[];
  /** 操作参数约束 */
  params?: DownloadPluginOperationParamsSchema;
}

/** 下载插件任务操作执行载荷 */
export interface DownloadPluginOperationPayload {
  /** 任务快照 */
  task: DownloadPluginTaskSnapshot;
  /** 操作参数 */
  params: Record<string, string | number | boolean>;
}

/** 下载插件引擎约束 */
export interface DownloadPluginEngines {
  /** 兼容的宿主版本 semver 范围 */
  yuna?: string;
}

/** 下载插件清单 */
export interface DownloadPluginManifest {
  /** 插件唯一标识 */
  id: string;
  /** 插件名称 */
  name: string;
  /** 插件版本 */
  version: string;
  /** 插件描述 */
  description: string;
  /** 插件作者 */
  author: string;
  /** 是否内置插件 */
  builtin: boolean;
  /** 默认是否启用 */
  enabled: boolean;
  /** 声明的钩子 */
  hooks: DownloadPluginHookName[];
  /** 声明的必需能力 */
  permissions: DownloadPluginCapabilityName[];
  /** 声明的可选能力，默认拒绝 */
  optionalPermissions?: DownloadPluginCapabilityName[];
  /** 配置字段 */
  config: DownloadPluginConfigField[];
  /** 外部插件清单版本 */
  apiVersion?: number;
  /** 引擎兼容约束 */
  engines?: DownloadPluginEngines;
  /** 网络作用域（http 能力按 scheme/host/path 限制） */
  hostPermissions?: string[];
  /** 声明式规则 */
  rules?: DownloadPluginDeclarativeRule[];
  /** 脚本入口相对路径 */
  main?: string;
  /** 插件命令 */
  commands?: DownloadPluginCommand[];
  /** 任务操作 */
  operations?: DownloadPluginOperation[];
}
