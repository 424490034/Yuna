import { PluginError } from './errors';
import type { PluginResolveHost } from './sourceUrlGuard';
import type {
  PluginPaths,
  PluginRegistry,
  TrustRootResolution,
} from './types';

/** 插件生命周期上下文 */
export interface PluginLifecycleContext {
  /** 插件注册表 */
  registry: PluginRegistry;
  /** 插件路径 */
  paths: PluginPaths;
  /** 时间源 */
  now: () => number;
  /** 宿主版本 */
  hostVersion?: string;
  /** 是否允许未签名插件 */
  allowUnsigned: boolean;
  /** 信任根解析结果 */
  trustRoot: TrustRootResolution;
  /** 远程请求实现 */
  fetchImpl?: typeof fetch;
  /** 远程主机解析 */
  resolveHost?: PluginResolveHost;
  /** 注册表配置根目录 */
  marketplaceBaseDir?: string;
  /** 远程来源包大小上限 */
  maxSourceBytes?: number;
  /** 远程来源最大重定向次数 */
  maxSourceRedirects?: number;
}

/** 断言信任根可用 */
export const assertTrustRoot = (
  context: PluginLifecycleContext,
): void => {
  if (context.trustRoot.status !== 'ok') {
    throw new PluginError(
      'PLUGIN_TRUST_ROOT_INVALID',
      503,
      `插件信任根不可用：${
        context.trustRoot.error ?? context.trustRoot.status
      }`,
    );
  }
};
