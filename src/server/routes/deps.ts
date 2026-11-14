import type { DownloadCore, ServerConfig } from '../core/types';

/** 路由依赖 */
export interface RouteDeps {
  /** 服务配置 */
  config: ServerConfig;
  /** 下载核心 */
  core: DownloadCore;
  /** 服务启动时间 */
  startedAt: number;
}
