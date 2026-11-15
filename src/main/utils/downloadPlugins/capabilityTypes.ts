import type { DownloadPluginConfig } from './manifestTypes';

/** 日志级别 */
export type DownloadPluginLogLevel = 'info' | 'warn' | 'error';

/** 插件日志条目 */
export interface DownloadPluginLogEntry {
  /** 日志序号 */
  id: number;
  /** 记录时间 */
  time: number;
  /** 日志级别 */
  level: DownloadPluginLogLevel;
  /** 日志内容 */
  message: string;
}

/** 插件日志接口 */
export interface DownloadPluginLogApi {
  /** 记录普通日志 */
  info(message: string): void;
  /** 记录警告日志 */
  warn(message: string): void;
  /** 记录错误日志 */
  error(message: string): void;
}

/** 插件应用信息接口 */
export interface DownloadPluginAppApi {
  /** 应用名称 */
  name: string;
  /** 应用版本 */
  version: string;
  /** 运行平台 */
  platform: string;
  /** 当前语言 */
  locale: string;
}

/** 插件国际化接口 */
export interface DownloadPluginI18nApi {
  /** 解析文案 */
  t(key: string, params?: Record<string, string | number>): string;
}

/** 插件键值存储接口 */
export interface DownloadPluginStorageApi {
  /** 读取值 */
  get(key: string): string | undefined;
  /** 写入值 */
  set(key: string, value: string): void;
  /** 删除值 */
  delete(key: string): void;
  /** 读取全部值 */
  getAll(): Record<string, string>;
}

/** 插件元数据接口 */
export interface DownloadPluginMetadataApi {
  /** 读取值 */
  get(key: string): string | undefined;
  /** 判断是否存在 */
  has(key: string): boolean;
  /** 读取全部值 */
  getAll(): Record<string, string>;
  /** 写入值（仅创建前钩子可用） */
  set?(key: string, value: string): void;
  /** 删除值（仅创建前钩子可用） */
  delete?(key: string): void;
}

/** 站内通知事件 */
export interface DownloadPluginNotifyEvent {
  /** 通知标题 */
  title: string;
  /** 通知内容 */
  body: string;
  /** 通知级别 */
  level?: 'info' | 'warning' | 'error';
}

/** 插件站内通知接口 */
export interface DownloadPluginNotifyApi {
  /** 发送站内通知 */
  notify(event: DownloadPluginNotifyEvent): void;
}

/** 受控 HTTP 请求 */
export interface DownloadPluginHttpRequest {
  /** 请求地址 */
  url: string;
  /** 请求方法 */
  method?: 'GET' | 'HEAD' | 'POST';
  /** 请求头 */
  headers?: Record<string, string>;
  /** 请求体 */
  body?: string;
  /** 请求超时（毫秒） */
  timeoutMs?: number;
}

/** 受控 HTTP 响应 */
export interface DownloadPluginHttpResponse {
  /** 响应状态码 */
  status: number;
  /** 响应头 */
  headers: Record<string, string>;
  /** 响应文本 */
  body: string;
  /** 响应是否被截断 */
  truncated: boolean;
}

/** 插件受控 HTTP 接口 */
export interface DownloadPluginHttpApi {
  /** 发起请求 */
  request(
    request: DownloadPluginHttpRequest,
  ): Promise<DownloadPluginHttpResponse>;
}

/** 插件能力集合 */
export type DownloadPluginDigestAlgorithm = 'md5' | 'sha1' | 'sha256';

export interface DownloadPluginCryptoApi {
  digest(algorithm: DownloadPluginDigestAlgorithm, data: string): string;
  hmac(
    algorithm: DownloadPluginDigestAlgorithm,
    key: string,
    data: string,
  ): string;
  randomBytes(length: number): string;
  base64Encode(data: string): string;
  base64Decode(data: string): string;
}

export interface DownloadPluginCapabilities {
  /** 日志能力 */
  log?: DownloadPluginLogApi;
  /** 应用信息能力 */
  app?: DownloadPluginAppApi;
  /** 国际化能力 */
  i18n?: DownloadPluginI18nApi;
  /** 存储能力 */
  storage?: DownloadPluginStorageApi;
  /** 元数据能力 */
  metadata?: DownloadPluginMetadataApi;
  /** 通知能力 */
  notify?: DownloadPluginNotifyApi;
  /** 受控 HTTP 能力 */
  http?: DownloadPluginHttpApi;
  /** Controlled crypto operations */
  crypto?: DownloadPluginCryptoApi;
}

/** 插件运行时接口 */
export interface DownloadPluginApi {
  /** 插件标识 */
  pluginId: string;
  /** 当前配置 */
  config: DownloadPluginConfig;
  /** 可用能力 */
  capabilities: DownloadPluginCapabilities;
}
