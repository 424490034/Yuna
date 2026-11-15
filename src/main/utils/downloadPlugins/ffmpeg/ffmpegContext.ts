import type { PluginFsStorage } from '../fsStorage/fsStorage';
import type { DownloadPluginFfmpegScope } from './ffmpegTypes';

/** FFmpeg 会话上下文 */
export interface FfmpegSessionContext {
  /** 插件标识 */
  pluginId: string;
  /** 插件文件存储 */
  storage: PluginFsStorage;
  /** 插件文件存储根目录 */
  storageRoot: string;
  /** 调用范围 */
  scope: DownloadPluginFfmpegScope;
}
