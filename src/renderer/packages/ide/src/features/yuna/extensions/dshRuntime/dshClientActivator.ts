/**
 * dshClientActivator — DSH 生态插件客户端 bundle 的激活（渲染层）。
 *
 * 链路：安装模块壳 → 拉取 bundle 源码求值（经 pluginClientLoader 缓存）→
 * 差集定位 bundle 自注册的模块 → 调用其 apply(ctx)（ctx 由 dshContextShim 提供）→
 * 槽位贡献经映射落入宿主注册表。
 *
 * 口径：
 *   - 仅对「无 slots 导出」的 bundle 走本路径（yuna 原生 slots 形态优先）
 *   - 重复激活先由调用方（pluginSlotActivator）回收旧贡献，本模块 apply 幂等重建
 *   - bundle 缓存命中时无新注册差集，回落首次激活记录的模块 id
 */
import {
  evaluateDshModuleGraph,
  getDshPluginModule,
  installDshModuleLoader,
  listDshPluginModuleIds,
} from './dshModuleRegistry';
import { createDshPluginContext } from './dshContextShim';
import { disposeDshConfigFormsFor } from './dshConfigFormsBridge';
import { loadPluginClientModule } from '../pluginClientLoader';

/** 激活结果 */
export interface DshActivationResult {
  /** 是否激活成功 */
  ok: boolean;
  /** 已登记的宿主槽位名 */
  registeredSlots: string[];
  /** 映射不到被丢弃的 dsh 槽位名 */
  unsupportedSlots: string[];
  /** 全部资源回收函数（槽位注册 + effect；调用方并入插件级注销） */
  disposers: Array<() => void>;
  /** 失败原因 */
  error?: string;
}

/** 插件 id → 首次激活定位到的 bundle 模块 id（缓存命中重复激活用） */
const dshModuleIdByPluginId = new Map<string, string>();

/**
 * 从插件贡献键推导 bundle 自注册的模块名（官方语义：模块 id 即插件包名）
 *
 * `user:D:/.../dsh-at-file` → `dsh-at-file`；`bundle:remote-access` → `remote-access`。
 * combo 共享求值下差集只对组合内首个激活的插件有效（见 activateDshClientModule 内注），
 * 名称定位是组合内其余插件的主定位路径。
 *
 * @param pluginId 插件贡献键
 * @returns 期望的 bundle 模块名（无法推导为空串）
 */
function pluginModuleNameOf(pluginId: string): string {
  const afterScheme = pluginId.includes(':') ? pluginId.slice(pluginId.indexOf(':') + 1) : pluginId;
  const segments = afterScheme.split(/[\\/]/).filter((segment) => segment.length > 0);
  return segments[segments.length - 1] ?? afterScheme;
}

/**
 * 构造缺省客户端配置面（官方 apply(ctx, config) 的响应式字段读取兼容）
 *
 * 官方客户端插件经 schemastery 解析后的配置字段提供 `.get()` 读取（如
 * dsh-app-cast 的 reconnectDelayMs）；宿主未提供行配置时字段读取返回 undefined，
 * 插件回落自身缺省值，避免 `config.reconnectDelayMs.get()` 触发空引用。
 *
 * @returns 配置代理对象
 */
function createDefaultClientConfig(): Record<string, unknown> {
  return new Proxy({} as Record<string, unknown>, {
    get: (target, prop): unknown => {
      if (typeof prop !== 'string' || prop === 'then' || prop === 'toJSON') {
        return undefined;
      }
      if (prop in target) {
        return target[prop];
      }
      // info 任意配置字段：暴露响应式读取面（value 缺省由插件自行回落）
      return { get: (): unknown => undefined };
    },
  });
}

/** 激活记录（插件 id → 最近一次结果；诊断全局读取） */
const activationLog = new Map<string, { ok: boolean; error?: string; registeredSlots: string[] }>();

/** 把激活记录挂到诊断全局（实机 CDP 排查用） */
const recordActivation = (
  pluginId: string,
  result: { ok: boolean; error?: string; registeredSlots: string[] },
): void => {
  activationLog.set(pluginId, { ...result });
  if (typeof window !== 'undefined' && window.__yunaPluginClientDebug) {
    window.__yunaPluginClientDebug.activations = activationLog;
  }
};

/**
 * 激活 DSH 插件客户端 bundle
 *
 * @param pluginId 插件 id（槽位归属）
 * @param entryUrl bundle 源码地址（宿主端点）
 * @param knownBefore 求值前的模块 id 快照（调用方已先行求值时必须透传，否则差集失效）
 * @returns 激活结果
 */
export async function activateDshClientModule(
  pluginId: string,
  entryUrl: string,
  knownBefore?: ReadonlySet<string>,
): Promise<DshActivationResult> {
  installDshModuleLoader();
  const before = knownBefore ?? new Set(listDshPluginModuleIds());
  const loaded = await loadPluginClientModule(entryUrl);
  if (!loaded.ok) {
    recordActivation(pluginId, {
      ok: false,
      error: loaded.error ?? 'dsh-client-load-failed',
      registeredSlots: [],
    });
    return {
      ok: false,
      registeredSlots: [],
      unsupportedSlots: [],
      disposers: [],
      error: loaded.error ?? 'dsh-client-load-failed',
    };
  }
  // info 官方 __DSH_BOOT__ 图语义：bundle 源码求值只完成 factory 注册，图在此统一求值
  //      （require 可跨模块懒解析，求值顺序不再约束插件 bundle 的模块引用关系）
  const graphFailures = evaluateDshModuleGraph();
  // info 差集定位本次求值自注册的模块 id；缓存命中时回落首次记录。
  //      combo 共享求值下差集只对组合内首个激活的插件成立（一次求值注册多个模块，
  //      后续激活复用缓存无新差集），故先按官方「模块 id 即插件包名」语义做
  //      名称精确/后缀定位（行包 id 可差 dsh- 包前缀），差集仅作兜底。
  const freshModuleId = listDshPluginModuleIds().find((id) => !before.has(id));
  const moduleName = pluginModuleNameOf(pluginId);
  const registeredIds = listDshPluginModuleIds();
  let moduleId = moduleName ? registeredIds.find((id) => id === moduleName) : undefined;
  if (!moduleId && moduleName) {
    moduleId = registeredIds.find((id) => id.endsWith(`-${moduleName}`));
  }
  moduleId = moduleId ?? freshModuleId ?? dshModuleIdByPluginId.get(pluginId);
  if (!moduleId) {
    // info 图求值失败时把原因并入错误（插件 bundle 的 require 缺失等可见可查）
    const graphReason = graphFailures.map((item) => `${item.id}: ${item.reason}`).join('；');
    const message = graphReason ? `dsh-module-not-registered (${graphReason})` : 'dsh-module-not-registered';
    recordActivation(pluginId, { ok: false, error: message, registeredSlots: [] });
    return {
      ok: false,
      registeredSlots: [],
      unsupportedSlots: [],
      disposers: [],
      error: message,
    };
  }
  dshModuleIdByPluginId.set(pluginId, moduleId);
  const exports = getDshPluginModule(moduleId) as { apply?: unknown } | undefined;
  if (typeof exports?.apply !== 'function') {
    recordActivation(pluginId, { ok: false, error: 'dsh-apply-missing', registeredSlots: [] });
    return {
      ok: false,
      registeredSlots: [],
      unsupportedSlots: [],
      disposers: [],
      error: 'dsh-apply-missing',
    };
  }
  const bundle = createDshPluginContext(pluginId);
  // info 官方 ConfigForms ctx.effect 语义：configForms controller 随插件上下文回收。
  //      并入 bundle disposers（apply 成功路径随插件注销成组回收；apply 抛错路径同步回收）
  bundle.disposers.push(() => disposeDshConfigFormsFor(pluginId));
  try {
    const applyResult = (
      exports.apply as (context: unknown, config?: unknown) => unknown
    )(bundle.ctx, createDefaultClientConfig());
    // info 官方 apply 可为异步（CUA 客户端 await 挂载 remote 与权限面板）：等待装配完成，
    //      返回的释放器并入插件级 disposers 随卸载成组回收
    const disposer = await Promise.resolve(applyResult);
    if (typeof disposer === 'function') {
      bundle.disposers.push(disposer as () => void);
    }
  } catch (error) {
    // info apply 抛错/异步 reject 按激活失败处理：已注册的槽位贡献一并回收
    for (const dispose of bundle.disposers) {
      dispose();
    }
    const message = `dsh-apply-threw: ${error instanceof Error ? error.message : String(error)}`;
    recordActivation(pluginId, { ok: false, error: message, registeredSlots: [] });
    return {
      ok: false,
      registeredSlots: [],
      unsupportedSlots: bundle.unsupportedSlots,
      disposers: [],
      error: message,
    };
  }
  recordActivation(pluginId, {
    ok: true,
    registeredSlots: bundle.registeredSlots,
  });
  return {
    ok: true,
    registeredSlots: bundle.registeredSlots,
    unsupportedSlots: bundle.unsupportedSlots,
    disposers: bundle.disposers,
  };
}

/**
 * 清理单个插件的 dsh 激活记录（槽位回收/工作区切换时同步移除模块定位缓存与诊断日志）
 *
 * @param pluginId 插件 id
 */
export function forgetDshClientActivation(pluginId: string): void {
  dshModuleIdByPluginId.delete(pluginId);
  activationLog.delete(pluginId);
  if (typeof window !== 'undefined' && window.__yunaPluginClientDebug) {
    window.__yunaPluginClientDebug.activations = activationLog;
  }
}

/**
 * 清空激活记录（测试用；不回收贡献——由调用方 deactivate 负责）
 */
export function resetDshClientActivationsForTest(): void {
  dshModuleIdByPluginId.clear();
  activationLog.clear();
  if (typeof window !== 'undefined' && window.__yunaPluginClientDebug) {
    window.__yunaPluginClientDebug.activations = activationLog;
  }
}
