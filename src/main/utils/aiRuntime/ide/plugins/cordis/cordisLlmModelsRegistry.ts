/**
 * cordisLlmModelsRegistry — 插件 LLM 模型目录实时读（官方形态保持一致）。
 *
 * 保持一致官方 harness：模型目录的唯一权威是 cordis llm 服务自身，读取时实时直读
 * `ctx.llm.listProviders()` / `listModels()`。不保留副本快照、不维护版本号、
 * 不做事件重建——适配器 invalidate 后的下一次读取即新值，自研快照层
 * 「事件 → 全量重建 → 固化」的同步问题不再存在。
 *
 * 事件（llm/adapters-updated / llm/models-updated）仍订阅，但仅用于通知
 * 运行态聚合缓存失效（回调注入），由消费方下次读取时重新实时拉取。
 */
import { getCurrentPluginId } from './services/cordisServiceHost';
import {
  claimCordisLlmProviderOwner,
  getCordisLlmProviderOwner,
  releaseCordisLlmProviderOwner,
  resetCordisLlmProviderOwners,
  setCordisLlmProviderOwnershipInvalidator,
} from './cordisLlmProviderOwnership';
import { getSharedPluginState } from '../sharedPluginState';

/**
 * 构造插件模型条目 id（`plm-<provider>:<modelId>`）
 *
 * @param provider provider 路由标识
 * @param modelId 模型 id
 * @returns 全局唯一条目 id（跨消费点统一口径）
 */
export function cordisLlmModelEntryId(provider: string, modelId: string): string {
  return `plm-${provider}:${modelId}`;
}

/** 插件 LLM 模型条目（provider + 模型元数据，渲染层经运行态聚合口透传） */
export interface CordisLlmModelEntry {
  /** provider 路由标识（ctx.llm 的 provider id） */
  provider: string;
  /** provider 展示名 */
  providerName: string;
  /** 模型 id（GenerateOptions.model 口径） */
  modelId: string;
  /** 模型展示名 */
  modelName: string;
  /** 模型描述（官方适配器可选提供） */
  description?: string;
}

/** 官方 LLM 服务窄接口（结构类型，避免 import 官方包类型） */
interface CordisLlmRuntimeSource {
  /** 列出已注册 provider 路由（注册顺序） */
  listProviders: () => Array<{ id: string; name: string }>;
  /** 列出某 provider 下的模型目录（adapter catalog 驱动，实时） */
  listModels: (provider: string) => Promise<Array<{ id?: unknown; name?: unknown; description?: unknown }>>;
}

/** 事件订阅宿主窄接口 */
interface CordisLlmEventSource {
  /** cordis 事件订阅（payload-free 事件回调不消费参数） */
  on: (event: string, cb: () => void) => unknown;
}

/** 已安装模型拓扑监听的根上下文（跨 chunk 共享，保证重复挂载幂等） */
const watchedLlmContexts: WeakSet<object> = getSharedPluginState(
  'cordisLlmModelsRegistry.watchedContexts',
  () => new WeakSet<object>(),
);

/** 官方 registerAdapter 返回的句柄（可调用即释放，带 replace 改写路由集合） */
interface CordisLlmAdapterRegistrationHandle {
  (...args: unknown[]): unknown;
  replace?: (next: string[]) => void;
}

/** 可写 registerAdapter 的 llm 服务窄接口 */
interface CordisLlmWritableSource extends CordisLlmRuntimeSource {
  /** 注册模型适配器（插件经 ctx.llm 调用） */
  registerAdapter?: (providers: string[], adapter: unknown) => CordisLlmAdapterRegistrationHandle;
}

/** 已完成归属跟踪包装的 llm 服务实例（跨 chunk 共享单例） */
const trackedLlmSources: WeakSet<object> = getSharedPluginState(
  'cordisLlmModelsRegistry.trackedSources',
  () => new WeakSet<object>(),
);

/** 未知插件标识（无插件作用域时的兜底） */
const UNKNOWN_PLUGIN_ID = '(unknown)';

/**
 * 为 llm 服务安装 registerAdapter 归属跟踪（幂等）
 *
 * 插件 apply 执行在插件作用域内（runInPluginScope），此时调用 registerAdapter
 * 可由 AsyncLocalStorage 读取归属插件 id；包装后同步维护 provider 归属表，
 * 并拦截 replace 与释放回调避免残留。
 *
 * @param source llm 服务窄接口
 */
function installProviderOwnershipTracking(source: CordisLlmRuntimeSource): void {
  const writable = source as CordisLlmWritableSource;
  const original = writable.registerAdapter;
  if (typeof original !== 'function' || trackedLlmSources.has(writable)) {
    return;
  }
  trackedLlmSources.add(writable);
  writable.registerAdapter = function registerAdapterTracked(
    providers: string[],
    adapter: unknown,
  ): CordisLlmAdapterRegistrationHandle {
    const handle = original.call(writable, providers, adapter);
    if (!handle || typeof handle !== 'function') {
      return handle;
    }
    const pluginId = getCurrentPluginId();
    if (pluginId === UNKNOWN_PLUGIN_ID) {
      return handle;
    }
    /** 本次注册当前持有的 provider 集合 */
    const owned = new Set<string>();
    /** 同步归属表（先摘掉旧归属再写入新归属） */
    const track = (next: readonly string[]): void => {
      for (const provider of owned) {
        releaseCordisLlmProviderOwner(provider, pluginId);
      }
      owned.clear();
      for (const provider of next) {
        owned.add(provider);
        claimCordisLlmProviderOwner(provider, pluginId);
      }
    };
    track(providers);
    /** 释放后摘除归属标记 */
    const releaseOwnership = (): void => {
      for (const provider of owned) {
        releaseCordisLlmProviderOwner(provider, pluginId);
      }
      owned.clear();
    };
    const originalReplace = handle.replace;
    const wrapped = ((...args: unknown[]) => {
      releaseOwnership();
      return handle(...args);
    }) as CordisLlmAdapterRegistrationHandle;
    wrapped.replace = (next: string[]): void => {
      if (originalReplace) {
        originalReplace.call(handle, next);
      }
      track(next);
    };
    return wrapped;
  };
}

/** 读取 provider 路由归属插件 id（未跟踪到时返回 undefined） */
export { getCordisLlmProviderOwner };

/** llm 服务源与运行态缓存失效回调（跨 chunk 共享单例） */
const llmRegistryState = getSharedPluginState('cordisLlmModelsRegistry.state', () => ({
  /** llm 服务源（挂载时注入；dispose 时清空） */
  llmSource: undefined as CordisLlmRuntimeSource | undefined,
  /** 运行态聚合缓存失效回调（消费方注入；未注入时事件为 no-op） */
  invalidator: undefined as (() => void) | undefined,
}));

/**
 * 注入 llm 服务实时读源（运行时启动挂载官方 llm 服务后调用）
 *
 * @param ctx cordis 根 Context（按窄接口收窄）
 */
export function setCordisLlmRuntimeSource(ctx: unknown): void {
  const source = ctx as { llm?: CordisLlmRuntimeSource } | null;
  if (source?.llm && typeof source.llm.listProviders === 'function' && typeof source.llm.listModels === 'function') {
    installProviderOwnershipTracking(source.llm);
    llmRegistryState.llmSource = source.llm;
  } else {
    llmRegistryState.llmSource = undefined;
  }
}

/** 清空实时读源与 provider 归属表（运行时整体关闭时调用） */
export function resetCordisLlmRuntimeSource(): void {
  llmRegistryState.llmSource = undefined;
  resetCordisLlmProviderOwners();
}

/**
 * 注入运行态缓存失效回调（llm 事件触发时调用，消费方下次读取重新实时拉取）
 *
 * @param callback 失效回调
 */
export function setCordisLlmModelsInvalidator(callback: () => void): void {
  llmRegistryState.invalidator = callback;
  setCordisLlmProviderOwnershipInvalidator(invalidateCordisLlmModels);
}

/** 通知模型运行态缓存失效，供宿主在归属关系变化时主动调用 */
export function invalidateCordisLlmModels(): void {
  llmRegistryState.invalidator?.();
}

/** 单 provider 目录读取超时（毫秒）：网络型 discovery 可能长时间挂起，不得拖住聚合口关键路径 */
const PROVIDER_LIST_TIMEOUT_MS = 8000;

/**
 * 带超时的单 provider 目录读取（超时按无目录处理，不让单个 provider 拖垮实时读）
 *
 * @param llm llm 服务窄接口
 * @param provider provider id
 * @returns 模型行数组；超时/失败时空数组
 */
async function listModelsWithTimeout(
  llm: CordisLlmRuntimeSource,
  provider: string,
): Promise<Array<{ id?: unknown; name?: unknown; description?: unknown }>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      llm.listModels(provider),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`listModels timeout: ${provider}`)), PROVIDER_LIST_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // info 单 provider 目录读取失败/超时只影响该 provider：跳过并继续，不拖垮整个目录
    return [];
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * 实时读取插件模型目录（官方语义：权威在 llm 服务，读取即真值）
 *
 * @returns 模型条目数组；服务未挂载时为空
 */
export async function listCordisLlmModels(): Promise<CordisLlmModelEntry[]> {
  if (!llmRegistryState.llmSource) {
    return [];
  }
  // info 模块级 let 的收窄不会传入异步回调：先固化到局部常量
  const source = llmRegistryState.llmSource;
  const collected = new Map<string, CordisLlmModelEntry>();
  let providers: Array<{ id: string; name: string }>;
  try {
    providers = source.listProviders();
  } catch {
    return [];
  }
  // info 各 provider 并行读取（带超时）：最坏耗时 = 单 provider 超时上限，而非累加
  const perProvider = await Promise.all(
    providers.map(async (provider) => ({ provider, models: await listModelsWithTimeout(source, provider.id) })),
  );
  for (const { provider, models } of perProvider) {
    for (const model of models) {
      // info 宽进窄出：id/name 非合法字符串的条目直接丢弃
      if (typeof model?.id !== 'string' || model.id.length === 0) {
        continue;
      }
      if (typeof model?.name !== 'string' || model.name.length === 0) {
        continue;
      }
      const key = `${provider.id}\u0000${model.id}`;
      // info provider+modelId 去重（首个 provider 命中优先）
      if (collected.has(key)) {
        continue;
      }
      collected.set(key, {
        provider: provider.id,
        providerName: provider.name,
        modelId: model.id,
        modelName: model.name,
        ...(typeof model.description === 'string' && model.description.length > 0
          ? { description: model.description }
          : {}),
      });
    }
  }
  return [...collected.values()];
}

/**
 * 订阅 llm 拓扑事件（幂等：同一 ctx 只挂一次；仅用于触发聚合缓存失效）
 *
 * @param ctx cordis 根 Context
 */
export function attachCordisLlmModelsWatcher(ctx: unknown): void {
  if (!ctx || typeof ctx !== 'object') {
    return;
  }
  const eventSource = ctx as CordisLlmEventSource;
  if (typeof eventSource.on !== 'function') {
    return;
  }
  if (watchedLlmContexts.has(eventSource)) {
    return;
  }
  watchedLlmContexts.add(eventSource);
  // info 两类官方事件均为 payload-free：只作失效信号，读取始终实时
  eventSource.on('llm/adapters-updated', () => {
    invalidateCordisLlmModels();
  });
  eventSource.on('llm/models-updated', () => {
    invalidateCordisLlmModels();
  });
}
