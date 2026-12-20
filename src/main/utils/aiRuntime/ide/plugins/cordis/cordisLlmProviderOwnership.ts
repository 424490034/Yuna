/**
 * cordisLlmProviderOwnership — 插件 LLM provider 归属表。
 *
 * 记录 ctx.llm.registerAdapter 声明的 provider → 插件 id 归属关系，
 * 供运行态按工作区作用域过滤外来项目插件模型，并在插件卸载时回收归属。
 */
import { getSharedPluginState } from '../sharedPluginState';

/** provider 路由 → 归属插件 id（跨 chunk 共享单例） */
const providerOwnerByProvider: Map<string, string> = getSharedPluginState(
  'cordisLlmProviderOwnership.providerOwnerByProvider',
  () => new Map<string, string>(),
);

/** 归属变化后的目录失效回调（跨 chunk 共享） */
const ownershipState = getSharedPluginState('cordisLlmProviderOwnership.invalidator', () => ({
  callback: undefined as (() => void) | undefined,
}));

/** 设置 provider 归属变化后的目录失效回调 */
export function setCordisLlmProviderOwnershipInvalidator(callback: () => void): void {
  ownershipState.callback = callback;
}

/** 登记 provider 归指定插件所有 */
export function claimCordisLlmProviderOwner(provider: string, pluginId: string): void {
  providerOwnerByProvider.set(provider, pluginId);
}

/** 释放单个 provider 归属（仅当当前归属插件匹配时删除，避免误删新归属） */
export function releaseCordisLlmProviderOwner(provider: string, pluginId: string): void {
  if (providerOwnerByProvider.get(provider) === pluginId) {
    providerOwnerByProvider.delete(provider);
  }
}

/**
 * 回收指定插件名下的全部 provider 归属（插件卸载/热更时调用）
 *
 * @returns 是否确实删除了归属记录
 */
export function releaseCordisLlmProviderOwners(pluginId: string): boolean {
  /** 本轮是否删除了归属记录 */
  let released = false;
  for (const [provider, owner] of providerOwnerByProvider) {
    if (owner === pluginId) {
      providerOwnerByProvider.delete(provider);
      released = true;
    }
  }
  if (released) {
    ownershipState.callback?.();
  }
  return released;
}

/** 读取 provider 归属插件 id（未跟踪到时返回 undefined） */
export function getCordisLlmProviderOwner(provider: string): string | undefined {
  return providerOwnerByProvider.get(provider);
}

/** 清空全部 provider 归属（运行态整体关闭时调用） */
export function resetCordisLlmProviderOwners(): void {
  providerOwnerByProvider.clear();
}
