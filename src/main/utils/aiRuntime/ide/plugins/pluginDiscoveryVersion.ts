/**
 * pluginDiscoveryVersion — 插件发现全局版本号
 *
 * 任何影响插件发现的磁盘/配置变更（安装/卸载/启停/目录切换/市场刷新）都会递增版本号，
 * 运行态与 LSP 汇总以版本号驱动缓存失效，避免重复扫盘。
 */

import { getSharedPluginState } from './sharedPluginState';

/** 当前发现版本号（进程内单调递增；跨 chunk 共享单例） */
const discoveryState = getSharedPluginState('pluginDiscoveryVersion.state', () => ({ version: 0 }));

/** 读取当前发现版本号 */
export function getPluginDiscoveryVersion(): number {
  return discoveryState.version;
}

/** 递增并返回最新发现版本号 */
export function bumpPluginDiscoveryVersion(): number {
  discoveryState.version += 1;
  return discoveryState.version;
}
