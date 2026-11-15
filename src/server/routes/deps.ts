import type { DownloadCore, ServerConfig } from '../core/types';
import type { DeviceTokenStore } from '../auth/deviceTokenStore';
import type { PairingService } from '../auth/pairing';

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
  /** 认证运行时 */
  auth?: AuthRuntime;
  /** 服务启动时间 */
  startedAt: number;
}
