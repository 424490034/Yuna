/** 下载插件钩子名称 */
export type DownloadPluginHookName =
  | 'beforeCreate'
  | 'afterComplete'
  | 'onError';

/** 下载插件能力名称 */
export type DownloadPluginCapabilityName =
  | 'log'
  | 'app'
  | 'i18n'
  | 'storage'
  | 'metadata'
  | 'notify';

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
  /** 声明的能力 */
  permissions: DownloadPluginCapabilityName[];
  /** 配置字段 */
  config: DownloadPluginConfigField[];
}
