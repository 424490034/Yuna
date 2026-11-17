import type { PluginFsStorage } from '../../../main/utils/downloadPlugins/fsStorage/fsStorage';
import type { PluginSecretStore } from '../../../main/utils/downloadPlugins/secretStore/secretStore';
import type {
  DownloadPluginAppApi,
  DownloadPluginCapabilityName,
  DownloadPluginConfig,
  DownloadPluginFfmpegApi,
  DownloadPluginLogLevel,
  DownloadPluginNotifyEvent,
} from '../../../main/utils/downloadPlugins/types';

/** 能力上下文 */
export interface PluginCapabilityContext {
  /** 插件标识 */
  pluginId: string;
  /** 实际生效能力 */
  permissions: ReadonlySet<DownloadPluginCapabilityName>;
  /** 元数据是否可写 */
  writableMetadata: boolean;
  /** 插件配置 */
  config: DownloadPluginConfig;
  /** 读取键值存储 */
  getStorage(): Record<string, string>;
  /** 写入键值存储 */
  setStorageItem(key: string, value: string): void;
  /** 删除键值存储 */
  deleteStorageItem(key: string): void;
  /** 元数据映射 */
  metadata: Map<string, string>;
  /** 追加日志 */
  appendLog(level: DownloadPluginLogLevel, message: string): void;
  /** 发送通知 */
  notify(event: DownloadPluginNotifyEvent): void;
  /** 应用信息 */
  appInfo: DownloadPluginAppApi;
  /** 网络作用域 */
  hostPermissions: string[];
  /** 文件存储 */
  fsStorage?: PluginFsStorage;
  /** 密钥存储 */
  secret?: PluginSecretStore;
  /** FFmpeg 能力 */
  ffmpeg?: DownloadPluginFfmpegApi | null;
}

/** 断言具备能力 */
export const requirePermission = (
  context: PluginCapabilityContext,
  permission: DownloadPluginCapabilityName,
): void => {
  if (!context.permissions.has(permission)) {
    throw new Error(`插件未声明该能力：${permission}`);
  }
};
