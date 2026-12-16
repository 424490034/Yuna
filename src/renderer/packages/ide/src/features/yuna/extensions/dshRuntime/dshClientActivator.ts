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
  evictDshModulesByOwners,
  getDshPluginModule,
  installDshModuleLoader,
  listDshPluginModuleIds,
} from './dshModuleRegistry';
import { createDshPluginContext } from './dshContextShim';
import { disposeDshConfigFormsFor } from './dshConfigFormsBridge';
import {
  getOrCreateSyncedConfigEntry,
  type SyncedConfigEntry,
  type SyncedConfigValues,
} from './syncedConfig';
import { evictPluginClientModule, loadPluginClientModule } from '../pluginClientLoader';

/** 激活选项（同步配置寻址） */
export interface DshClientActivationOptions {
  /** 包名（同步配置按包名寻址；缺省回落插件 id） */
  packageName?: string;
  /** 宿主下发的顶层 volatile 同步配置值 */
  config?: SyncedConfigValues;
}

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

/** 插件 id → 最近一次激活的入口地址（回收时同步释放加载器模块求值缓存） */
const entryUrlByPluginId = new Map<string, string>();

/** 插件 id → 当前同步配置激活（回收时释放，后续值等待下次激活） */
const syncedActivationByPluginId = new Map<string, { entry: SyncedConfigEntry; activation: object }>();

/**
 * 解包模块导出（官方 unwrapExports 语义：`default` 优先，`__esModule` 再剥一层）
 *
 * @param value 原始模块导出
 * @returns 解包后的插件导出
 */
function unwrapPluginExport(value: unknown): unknown {
  let current = value;
  for (let depth = 0; depth < 3; depth += 1) {
    if (current === null || current === undefined || typeof current === 'function') {
      break;
    }
    if (typeof current !== 'object') {
      break;
    }
    if (!Object.prototype.hasOwnProperty.call(current, 'default')) {
      break;
    }
    const next = (current as { default?: unknown }).default;
    if (next === undefined || next === current) {
      break;
    }
    current = next;
  }
  return current;
}

/**
 * 判断函数是否为可构造插件（排除箭头函数与 generator）
 *
 * @param fn 候选函数
 * @returns 是否用 new 构造
 */
function isConstructablePlugin(fn: (...args: never[]) => unknown): boolean {
  const plain = fn as unknown as { prototype?: unknown };
  if (!plain.prototype) {
    return false;
  }
  const tag = Object.prototype.toString.call(fn);
  if (tag === '[object GeneratorFunction]' || tag === '[object AsyncGeneratorFunction]') {
    return false;
  }
  return true;
}

/**
 * 解析插件调用方式（对象导出取自有 apply；函数导出按构造/直调）
 *
 * @param resolved 解包后的插件导出
 * @returns 调用函数；无可用入口为 null
 */
function resolvePluginInvoker(resolved: unknown): ((ctx: unknown, config: unknown) => unknown) | null {
  if (typeof resolved === 'function') {
    if (isConstructablePlugin(resolved as (...args: never[]) => unknown)) {
      const ctor = resolved as unknown as new (ctx: unknown, config: unknown) => unknown;
      return (ctx, config) => Reflect.construct(ctor, [ctx, config]);
    }
    const callable = resolved as (ctx: unknown, config: unknown) => unknown;
    return (ctx, config) => callable(ctx, config);
  }
  if (resolved !== null && typeof resolved === 'object') {
    // info 仅取自有 apply：函数导出的 Function.prototype.apply 不得被误判为插件入口
    if (Object.prototype.hasOwnProperty.call(resolved, 'apply')) {
      const applyFn = (resolved as { apply?: unknown }).apply;
      if (typeof applyFn === 'function') {
        return (ctx, config) => (applyFn as (c: unknown, cfg: unknown) => unknown).call(resolved, ctx, config);
      }
    }
  }
  return null;
}

/**
 * 判断插件导出是否自带 Client Config schema
 *
 * @param resolved 解包后的插件导出
 * @returns Config schema 是否存在
 */
function hasClientConfigSchema(resolved: unknown): boolean {
  if (resolved === null || resolved === undefined) {
    return false;
  }
  if (typeof resolved !== 'function' && typeof resolved !== 'object') {
    return false;
  }
  const config = (resolved as { Config?: unknown }).Config;
  return config !== undefined && config !== null;
}

/**
 * 解析插件自带 Config schema 的配置（解析失败回落空对象）
 *
 * @param resolved 解包后的插件导出
 * @param raw 原始配置
 * @returns 解析后的配置
 */
function resolveClientOwnConfig(resolved: unknown, raw: unknown): unknown {
  const schema = (resolved as { Config?: unknown } | null | undefined)?.Config;
  if (typeof schema === 'function') {
    try {
      return (schema as (input: unknown) => unknown)(raw ?? {});
    } catch {
      return raw;
    }
  }
  if (schema !== null && typeof schema === 'object') {
    const standard = (schema as { '~standard'?: { validate?: unknown } })['~standard'];
    if (standard && typeof standard.validate === 'function') {
      const result = (standard.validate as (input: unknown) => { value?: unknown })(raw ?? {});
      if (result && 'value' in result) {
        return result.value;
      }
    }
  }
  return raw;
}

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
 * @param options 同步配置选项（包名与同步值）
 * @returns 激活结果
 */
export async function activateDshClientModule(
  pluginId: string,
  entryUrl: string,
  knownBefore?: ReadonlySet<string>,
  options?: DshClientActivationOptions,
): Promise<DshActivationResult> {
  installDshModuleLoader();
  const before = knownBefore ?? new Set(listDshPluginModuleIds());
  entryUrlByPluginId.set(pluginId, entryUrl);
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
  const rawExports = getDshPluginModule(moduleId);
  // info 解包默认导出（类导出 `holder.default`；兼容嵌套 default），对象导出保留自有 apply
  let resolved = unwrapPluginExport(rawExports);
  let invoke = resolvePluginInvoker(resolved);
  if (!invoke && rawExports !== null && typeof rawExports === 'object' && rawExports !== resolved) {
    const rawInvoke = resolvePluginInvoker(rawExports);
    if (rawInvoke) {
      resolved = rawExports;
      invoke = rawInvoke;
    }
  }
  if (!invoke) {
    recordActivation(pluginId, { ok: false, error: 'dsh-apply-missing', registeredSlots: [] });
    return {
      ok: false,
      registeredSlots: [],
      unsupportedSlots: [],
      disposers: [],
      error: 'dsh-apply-missing',
    };
  }
  const packageName = options?.packageName?.trim() || pluginId;
  const configEntry = getOrCreateSyncedConfigEntry(packageName);
  if (options?.config !== undefined) {
    configEntry.update(options.config);
  }
  // info 自带 Client Config schema 且宿主同步值非空：两者不能并存（官方同错误文案）
  const ownSchema = hasClientConfigSchema(resolved);
  if (ownSchema && !configEntry.empty) {
    const message = `client-modules: the Client face of ${packageName} exports a Config schema; synced configuration requires the Host schema alone`;
    recordActivation(pluginId, { ok: false, error: message, registeredSlots: [] });
    return {
      ok: false,
      registeredSlots: [],
      unsupportedSlots: [],
      disposers: [],
      error: message,
    };
  }
  const syncedActivation = ownSchema ? undefined : configEntry.activate();
  const pluginConfig = ownSchema ? resolveClientOwnConfig(resolved, options?.config) : syncedActivation;
  const bundle = createDshPluginContext(pluginId);
  // info 官方 ConfigForms ctx.effect 语义：configForms controller 随插件上下文回收。
  //      并入 bundle disposers（apply 成功路径随插件注销成组回收；apply 抛错路径同步回收）
  bundle.disposers.push(() => disposeDshConfigFormsFor(pluginId));
  if (syncedActivation) {
    // info 激活卸载释放同步配置：后续值等待下次激活
    bundle.disposers.push(() => configEntry.release(syncedActivation));
    syncedActivationByPluginId.set(pluginId, { entry: configEntry, activation: syncedActivation });
  }
  try {
    invoke(bundle.ctx, pluginConfig);
  } catch (error) {
    // info 调用抛错按激活失败处理：已注册的槽位贡献一并回收
    if (syncedActivation) {
      configEntry.release(syncedActivation);
    }
    syncedActivationByPluginId.delete(pluginId);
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
  const mappedModuleId = dshModuleIdByPluginId.get(pluginId);
  const derivedModuleName = pluginModuleNameOf(pluginId);
  const entryUrl = entryUrlByPluginId.get(pluginId);
  // info 释放当前同步配置激活：后续值等待下次激活
  const synced = syncedActivationByPluginId.get(pluginId);
  if (synced) {
    synced.entry.release(synced.activation);
    syncedActivationByPluginId.delete(pluginId);
  }
  dshModuleIdByPluginId.delete(pluginId);
  entryUrlByPluginId.delete(pluginId);
  activationLog.delete(pluginId);
  if (typeof window !== 'undefined' && window.__yunaPluginClientDebug) {
    window.__yunaPluginClientDebug.activations = activationLog;
  }
  // info 释放加载器模块求值缓存：下次激活重新求值最新源码（缓存源码仍需按 rev 新 URL 拉取）
  if (entryUrl) {
    evictPluginClientModule(entryUrl);
  }
  // info 卸载/切换/重载时回收该插件归属的模块图条目、chunk 与占位共享模块，避免旧导出驻留
  evictDshModulesByOwners([
    pluginId,
    ...(mappedModuleId ? [mappedModuleId] : []),
    ...(derivedModuleName && derivedModuleName !== pluginId ? [derivedModuleName] : []),
  ]);
}

/**
 * 清空激活记录（测试用；不回收贡献——由调用方 deactivate 负责）
 */
export function resetDshClientActivationsForTest(): void {
  for (const synced of syncedActivationByPluginId.values()) {
    synced.entry.release(synced.activation);
  }
  syncedActivationByPluginId.clear();
  dshModuleIdByPluginId.clear();
  entryUrlByPluginId.clear();
  activationLog.clear();
  if (typeof window !== 'undefined' && window.__yunaPluginClientDebug) {
    window.__yunaPluginClientDebug.activations = activationLog;
  }
}
