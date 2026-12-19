/**
 * 本地 LLM 供应商适配器的进程级注册表。
 *
 * 网关与主进程服务通过本模块取得同一个适配器实例，避免循环依赖与重复创建。
 */

import type { LocalLlmProviderAdapter } from './LocalLlmProviderAdapter';

// 当前生效的适配器实例
let activeAdapter: LocalLlmProviderAdapter | null = null;

// 注册当前生效的适配器
export function setActiveLocalLlmProviderAdapter(adapter: LocalLlmProviderAdapter | null): void {
  activeAdapter = adapter;
}

// 读取当前生效的适配器
export function getActiveLocalLlmProviderAdapter(): LocalLlmProviderAdapter | null {
  return activeAdapter;
}

// 仅在指定适配器仍是当前实例时清空，避免旧服务释放新实例
export function clearActiveLocalLlmProviderAdapter(adapter: LocalLlmProviderAdapter): void {
  if (activeAdapter === adapter) {
    activeAdapter = null;
  }
}
