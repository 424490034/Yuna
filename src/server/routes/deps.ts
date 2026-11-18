import type { DownloadCore, ServerConfig } from '../core/types';
import type { TrackerService } from '../core/tracker';
import type { DeviceTokenStore } from '../auth/deviceTokenStore';
import type { PairingService } from '../auth/pairing';
import type { OwnershipRegistry } from '../auth/ownership';

/** 认证运行时 */
export interface AuthRuntime {
  /** 操作员令牌 */
  operatorToken: string;
  /** 设备令牌存储 */
  deviceTokens: DeviceTokenStore;
  /** 配对服务 */
  pairing: PairingService;
}

/** 路由依赖 */
export interface RouteDeps {
  /** 服务配置 */
  config: ServerConfig;
  /** 下载核心 */
  core: DownloadCore;
  /** Tracker 服务 */
  trackers?: TrackerService;
  /** 认证运行时 */
  auth?: AuthRuntime;
  /** 任务归属注册表 */
  ownership?: OwnershipRegistry;
  /** 服务启动时间 */
  startedAt: number;
}
