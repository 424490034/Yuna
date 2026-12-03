/**
 * cordisLlmModelsRegistry — 插件 LLM 模型注册表（内存快照，宿主聚合口投影用）。
 *
 * 职责：
 *   1. 挂载官方 LLM 服务后订阅 llm/adapters-updated 与 llm/models-updated 事件
 *   2. 事件触发时经 ctx.llm.listProviders / listModels 重建插件模型快照
 *   3. 快照无变化不 bump 版本，变化才整体替换并递增版本（宿主运行态缓存键参与）
 *
 * 约束：注册表只存内存快照，不落盘；刷新内任何异常 console.warn 不抛出。
 */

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

/** 官方 LLM 模型元数据最小形状（仅取注册表消费的字段） */
interface WatcherModelInfo {
  provider: string;
  id: string;
  name: string;
  description?: string;
}

/**
 * 官方 LLM 服务窄接口（结构类型，避免 import 官方包类型导致 jest 沙箱加载 ESM 问题）
 */
export interface CordisLlmWatcherContext {
  /** 官方 LLM 运行时（listProviders 同步、listModels 异步） */
  llm: {
    /** 列出已注册 provider 路由（注册顺序） */
    listProviders: () => { id: string; name: string }[];
    /** 列出某 provider 下的模型目录 */
    listModels: (provider: string) => Promise<WatcherModelInfo[]>;
  };
  /** cordis 事件订阅（payload-free 事件回调不消费参数） */
  on: (event: string, cb: (arg?: unknown) => void) => unknown;
}

/** 模块级条目存储（刷新时整体替换） */
let entries: CordisLlmModelEntry[] = [];

/** 注册表变更版本号（宿主运行态缓存键参与，快照变化才递增） */
let registryVersion = 0;

/**
 * 读取注册表变更版本号
 *
 * @returns 单调递增版本号
 */
export function getCordisLlmModelsVersion(): number {
  return registryVersion;
}

/**
 * 读取全部插件模型条目（返回副本，防止调用方直接改写快照）
 *
 * @returns 插件模型条目数组
 */
export function listCordisLlmModels(): CordisLlmModelEntry[] {
  return [...entries];
}

/** 清空注册表（供测试/热重启使用；清空后版本号复位为 0） */
export function resetCordisLlmModelsForTest(): void {
  entries = [];
  registryVersion = 0;
}

/** 已挂 watcher 的 ctx 集合（同一 ctx 只挂一次） */
const attachedContexts = new WeakSet<object>();

/** 刷新去抖 token：并发刷新只有最新一次生效（同 tick 合并） */
let refreshToken = 0;

/**
 * 刷新插件模型快照（去抖 + 深比较，无变化不 bump 版本）
 *
 * @param ctx 官方 LLM 服务窄接口
 */
async function scheduleRefresh(ctx: CordisLlmWatcherContext): Promise<void> {
  // info token 计数实现同 tick 合并：新刷新发起后，旧一轮的落盘动作全部放弃
  const token = ++refreshToken;
  try {
    const providers = ctx.llm.listProviders();
    const collected = new Map<string, CordisLlmModelEntry>();
    for (const provider of providers) {
      const models = await ctx.llm.listModels(provider.id);
      // info 新一轮刷新已发起：本轮结果整体丢弃
      if (token !== refreshToken) {
        return;
      }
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
    if (token !== refreshToken) {
      return;
    }
    const next = [...collected.values()];
    // info 深比较：快照未变化时不整体替换、不 bump 版本（避免无谓的宿主缓存失效）
    if (JSON.stringify(next) === JSON.stringify(entries)) {
      return;
    }
    entries = next;
    registryVersion += 1;
  } catch (error) {
    // info 刷新失败只记录不抛出：注册表保持上一次快照，等待下一轮事件重试
    console.warn('[cordis-llm] 插件模型快照刷新失败', error);
  }
}

/**
 * 挂载插件模型 watcher（幂等：同一 ctx 只挂一次；挂载后先做一次全量刷新）
 *
 * @param ctx cordis 根 Context（运行时形状按窄接口收窄）
 */
export function attachCordisLlmModelsWatcher(ctx: unknown): void {
  if (!ctx || typeof ctx !== 'object') {
    return;
  }
  if (attachedContexts.has(ctx)) {
    return;
  }
  const watcherCtx = ctx as CordisLlmWatcherContext;
  if (
    !watcherCtx.llm ||
    typeof watcherCtx.llm.listProviders !== 'function' ||
    typeof watcherCtx.llm.listModels !== 'function' ||
    typeof watcherCtx.on !== 'function'
  ) {
    return;
  }
  attachedContexts.add(ctx);
  // info 两类官方事件均为 payload-free：触发统一走全量快照重建
  watcherCtx.on('llm/adapters-updated', () => {
    void scheduleRefresh(watcherCtx);
  });
  watcherCtx.on('llm/models-updated', () => {
    void scheduleRefresh(watcherCtx);
  });
  // info 挂载即刷一次：兜底服务实例化与适配器注册之间的事件窗口
  void scheduleRefresh(watcherCtx);
}
