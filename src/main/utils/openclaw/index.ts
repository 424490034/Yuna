/**
 * OpenClaw 模块入口
 * 提供统一的导出接口
 */

// Gateway 管理
export { GatewayManager, type GatewayStatus, type GatewayManagerEvents } from './gateway/manager';

// Gateway 客户端封装
export { GatewayClient } from './gateway/client';
// 服务层
export { ProviderService } from './services/providers/provider-service';
export { ElectronStoreSecretStore, getSecretStore } from './services/secrets/secret-store';
export type { SecretStore } from './services/secrets/secret-store';
export type { ProviderSecret } from './shared/providers/types';
// 类型定义
export type * from './shared/providers/types';
// 配置常量
export * from './config';
