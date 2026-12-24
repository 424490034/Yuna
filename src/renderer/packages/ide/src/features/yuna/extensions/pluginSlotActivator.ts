/**
 * pluginSlotActivator — 插件客户端 bundle 的槽位激活（渲染层）。
 *
 * 链路：读取插件清单声明的 client 入口 → 经 nodeServer 源码端点拉取 →
 * Blob 动态 import → 模块导出的 slot 贡献登记进槽位注册表。
 *
 * 约束：
 *   - client 入口必须是 http(s) 地址（本地路径被 pluginClientLoader 拒绝）
 *   - 模块可选导出 `slots`（槽位 id → 组件）或 `activate(ctx)`（自行注册）
 *   - 单个插件激活失败只记录原因，不影响其他插件与宿主
 */

import {
  HOST_SLOT_IDS,
  pluginSlotRegistry,
  type PluginSlotContext,
  type PluginSlotRegistration,
} from '../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { mapPluginSlotId } from './pluginSlotAliasMap';
import {
  loadPluginClientModule,
  fetchPluginClientSource,
  evictPluginClientModule,
  putPluginClientModule,
  type PluginClientModule,
} from './pluginClientLoader';
import { activateDshClientModule, forgetDshClientActivation, resetDshClientActivationsForTest } from './dshRuntime/dshClientActivator';
import {
  installDshModuleLoader,
  listDshPluginModuleIds,
  listPendingDshModuleIds,
  recordDshModuleOwnerMeta,
  registerDshPlaceholderModules,
} from './dshRuntime/dshModuleRegistry';
import { executeDshScriptRealm } from './dshRuntime/dshScriptRealm';
import { setDshAssetContext } from './dshRuntime/dshModuleRegistry';

/** 单插件客户端清单（宿主侧读取后下发） */
export interface PluginClientDescriptor {
  /** 插件 id（回收与排序用） */
  pluginId: string;
  /** 包名（同步配置按包名寻址） */
  packageName?: string;
  /** 宿主下发的顶层 volatile 同步配置值 */
  config?: Record<string, unknown>;
  /** 客户端入口源码地址（http(s)） */
  entryUrl: string;
  /** 声明要挂载的槽位 id（用于校验与自注册兜底） */
  declaredSlots?: string[];
  /** 排序优先级 */
  priority?: number;
  /** 官方 dsh.client.inject 包名依赖边（渲染层模块图共享依赖表消费） */
  inject?: string[];
  /** 官方 dsh.client.external 精确模块表请求 */
  external?: string[];
  /** 官方 dsh.client.immediately 一阶段预取（本轮激活优先于常规序） */
  immediately?: boolean;
  /** 官方 dsh.client.isolation（U-isolation：script 域 realm 求值；style 域样式 scoped） */
  isolation?: 'script' | 'style' | 'scriptandstyle';
  /** nodeServer API 基址（U-assets：require.asset 解析宿主资产分发 URL 用） */
  baseUrl?: string;
  /** 装配代次（调用方单调递增）：旧代次的激活与回收一律让位，避免盖掉新代次贡献 */
  ownerEpoch?: number;
}

/** 激活结果 */
export interface PluginSlotActivationResult {
  /** 是否激活成功 */
  ok: boolean;
  /** 已登记的槽位 id（映射后的宿主槽位名） */
  registeredSlots: string[];
  /** 映射/校验后不支持的槽位名（记录原因用） */
  unsupportedSlots?: string[];
  /** 失败原因 */
  error?: string;
}

/** 已激活插件的注销函数（插件 id → 注销全部槽位贡献） */
const disposers = new Map<string, Array<() => void>>();

/** 插件激活串行链（同 pluginId 的回收 → 求值 → 注册不可交叠） */
const activationChains = new Map<string, Promise<void>>();

/** 插件贡献归属代次（pluginId → 已生效的最大装配代次；旧代次不可再覆盖） */
const epochByPlugin = new Map<string, number>();

/** 插件最近一次激活的入口地址（回收时同步清理模块求值缓存） */
const entryUrlByPlugin = new Map<string, string>();

/** 装配代次发号器（单调递增；由本模块持有，跨调用方模块重载也不会回退） */
let epochSeq = 0;

/**
 * 开启一个装配代次
 *
 * 代次由激活层统一发号：调用方模块重载后仍能拿到更大的代次，不会出现
 * 「新代次号比历史归属代次小、激活被永久拦下」的错位。
 *
 * @returns 新代次（严格递增）
 */
export function openPluginActivationEpoch(): number {
  epochSeq += 1;
  return epochSeq;
}

/** script 隔离域资源回收（插件 id → realm dispose；激活成功并入插件注销清单） */
const realmDisposableByPlugin = new Map<string, () => void>();

/**
 * 读取模块导出的槽位组件映射
 *
 * 支持三种形态：
 *   - `slots: { [slotId]: (context) => ReactNode }`
 *   - `slots: { [slotId]: React.ComponentType }`（按函数直接当渲染器调用）
 *   - `slots: { [slotId]: forwardRef/memo 组件对象 }`（`$$typeof` 标记，直接当渲染器）
 *
 * @param module 插件模块导出
 * @returns 槽位 id → 渲染器
 */
function readSlotRenderers(module: PluginClientModule): Map<string, (context: PluginSlotContext) => unknown> {
  const out = new Map<string, (context: PluginSlotContext) => unknown>();
  const slots = module.slots;
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) {
    return out;
  }
  for (const [slotId, renderer] of Object.entries(slots as Record<string, unknown>)) {
    if (!slotId.trim()) {
      continue;
    }
    // info 函数与组件对象（$$typeof：forwardRef/memo）都可直接当渲染器（React 以 JSX 调用）
    if (typeof renderer === 'function' || (renderer && typeof renderer === 'object')) {
      out.set(slotId.trim(), renderer as (context: PluginSlotContext) => unknown);
    }
  }
  return out;
}

/**
 * 激活单个插件的客户端槽位
 *
 * 同一 pluginId 的激活按调用顺序串行执行：每次激活都以「回收旧贡献 → 求值 → 注册」为
 * 不可分割单元。并发激活（React 双挂载、插件变更风暴、HMR 轮询）交叠时，后一次回收
 * 必然发生在先一次注册完成之后，从根上避免同一插件被注册两份入口。
 *
 * @param descriptor 客户端清单
 * @returns 激活结果
 */
export async function activatePluginClientSlots(
  descriptor: PluginClientDescriptor,
): Promise<PluginSlotActivationResult> {
  const pluginId = descriptor.pluginId.trim();
  if (!pluginId) {
    return { ok: false, registeredSlots: [], error: 'plugin-id-empty' };
  }
  const previous = activationChains.get(pluginId) ?? Promise.resolve();
  const run = previous.then(
    () => activatePluginClientSlotsSerial(descriptor, pluginId),
    () => activatePluginClientSlotsSerial(descriptor, pluginId),
  );
  /** 串行链尾（吞掉结果与异常：链尾只用于排序，不传播错误） */
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  activationChains.set(pluginId, tail);
  try {
    return await run;
  } finally {
    if (activationChains.get(pluginId) === tail) {
      activationChains.delete(pluginId);
    }
  }
}

/**
 * 激活单个插件的客户端槽位（串行链内执行体）
 *
 * @param descriptor 客户端清单
 * @param pluginId 已归一化的插件 id
 * @returns 激活结果
 */
async function activatePluginClientSlotsSerial(
  descriptor: PluginClientDescriptor,
  pluginId: string,
): Promise<PluginSlotActivationResult> {
  // info 代次围栏：旧装配代次的激活一律作废。串行链只能保证顺序，无法保证新旧，
  //      旧代次若在此回收再注册，会把新代次已注册的贡献顶掉、随后又被自身回收，
  //      该插件入口会永久消失；代次小的激活直接让位，不触碰任何注册
  const epoch = descriptor.ownerEpoch;
  if (typeof epoch === 'number') {
    const current = epochByPlugin.get(pluginId);
    if (typeof current === 'number' && epoch < current) {
      return { ok: false, registeredSlots: [], error: 'activation-superseded' };
    }
    epochByPlugin.set(pluginId, epoch);
  }

  // info 重复激活先回收旧贡献，保证幂等（插件热更新 / 并发激活场景）
  deactivatePluginClientSlots(pluginId);
  // info 无代次回收会清理归属代次：本代代次已在围栏判定通过，回收后重新登记
  if (typeof epoch === 'number') {
    epochByPlugin.set(pluginId, epoch);
  }

  // info dsh bundle 在求值期自注册（window.__ModuleLoader__.load），模块壳必须在求值前就绪；
  //      同时快照求值前模块 id：activateDshClientModule 依赖该差集定位 bundle 模块
  installDshModuleLoader();
  // info 官方 dsh.client.inject/external 消费（U7）：声明的官方 client 模块按占位入共享依赖表
  //      （宿主等价物或空占位），bundle 的 require 不再因「未声明的官方模块」抛 dsh-module-not-found。
  //      裸名与 <pkg>/client 两种形态都注册（官方 external 允许子路径请求）
  registerDshPlaceholderModules([...(descriptor.inject ?? []), ...(descriptor.external ?? [])], pluginId);
  // info U-assets：注入包资产解析上下文（require.asset 把包内引用翻译成宿主分发 URL）
  const entryInstallDir = new URL(descriptor.entryUrl).searchParams.get('installDir');
  if (entryInstallDir && descriptor.baseUrl) {
    setDshAssetContext(pluginId, { installDir: entryInstallDir, baseUrl: descriptor.baseUrl });
  }
  // info 图行元信息登记：pluginEvents 流按真实声明字段与入口地址产出两阶段批次
  recordDshModuleOwnerMeta(pluginId, {
    pluginId,
    ...(descriptor.packageName ? { packageName: descriptor.packageName } : {}),
    inject: descriptor.inject ?? [],
    external: descriptor.external ?? [],
    immediately: descriptor.immediately === true,
    ...(descriptor.isolation ? { isolation: descriptor.isolation } : {}),
    entryUrl: descriptor.entryUrl,
    ...(entryInstallDir ? { installDir: entryInstallDir } : {}),
    ...(descriptor.baseUrl ? { baseUrl: descriptor.baseUrl } : {}),
  });
  const dshKnownBefore = new Set(listDshPluginModuleIds());

  // info U-isolation script 域（官方 PackageRealms 同构）：隔离包 bundle 在独立
  //      iframe realm 内求值（factory 注册落共享 __ModuleLoader__）；realm 成功注册
  //      factory 时主页面不再重复求值同口径码，后续图求值物化 realm 产物。
  //      realm 执行失败或未注册 factory 时降级主页面求值（功能正常性优先）。
  const wantsRealm = descriptor.isolation === 'script' || descriptor.isolation === 'scriptandstyle';
  let realmRegisteredFactories = false;
  if (wantsRealm) {
    const pendingBefore = new Set(listPendingDshModuleIds());
    const realmSource = await fetchPluginClientSource(descriptor.entryUrl);
    if (realmSource !== null) {
      const realm = await executeDshScriptRealm(pluginId, realmSource);
      if (!realm.ok) {
        console.warn(`[dsh-realm] ${pluginId} 隔离执行失败，降级主页面求值`, realm.error);
      } else {
        if (realm.dispose) {
          realmDisposableByPlugin.set(pluginId, realm.dispose);
        }
        // info 隔离域执行已注册 factory：主页面不再重复求值同口径码，后续图求值物化 realm 产物
        realmRegisteredFactories = listPendingDshModuleIds().some((id) => !pendingBefore.has(id));
      }
    }
  }

  if (realmRegisteredFactories) {
    putPluginClientModule(descriptor.entryUrl, {});
  }
  const loaded = await loadPluginClientModule(descriptor.entryUrl);
  if (!loaded.ok || !loaded.module) {
    return { ok: false, registeredSlots: [], error: loaded.error ?? 'plugin-client-load-failed' };
  }
  // info 记录插件入口地址：回收时按 URL 释放模块求值缓存（源码缓存保留，重载免网络重新求值）
  entryUrlByPlugin.set(pluginId, descriptor.entryUrl);
  const pluginDisposers: Array<() => void> = [];
  // info realm 资源并入插件注销清单（隔离域随插件卸载成组回收）
  const realmDispose = realmDisposableByPlugin.get(pluginId);
  if (realmDispose) {
    pluginDisposers.push(realmDispose);
    realmDisposableByPlugin.delete(pluginId);
  }

  const renderers = readSlotRenderers(loaded.module);
  if (renderers.size === 0) {
    // info 非 slots 导出形态：尝试 DSH 生态 bundle（apply(ctx) 自注册，槽名经映射入表）
    const dsh = await activateDshClientModule(pluginId, descriptor.entryUrl, dshKnownBefore, {
      ...(descriptor.packageName ? { packageName: descriptor.packageName } : {}),
      ...(descriptor.config ? { config: descriptor.config } : {}),
      ...(descriptor.baseUrl ? { baseUrl: descriptor.baseUrl } : {}),
    });
    if (dsh.ok) {
      // info dsh 激活的槽位贡献与 effect 资源并入本插件注销清单，统一回收
      pluginDisposers.push(...dsh.disposers);
      disposers.set(pluginId, pluginDisposers);
      return { ok: true, registeredSlots: dsh.registeredSlots, unsupportedSlots: dsh.unsupportedSlots };
    }
    return {
      ok: false,
      registeredSlots: [],
      error: dsh.error ?? 'plugin-client-no-slots',
    };
  }

  const declared = new Set(
    (descriptor.declaredSlots ?? [])
      // info dsh 生态槽位名先映射到宿主槽位名（无法映射的丢弃并记录）
      .map((item) => mapPluginSlotId(item))
      .filter((item): item is string => typeof item === 'string'),
  );
  const registeredSlots: string[] = [];
  const unsupportedSlots: string[] = [];
  for (const [slotId, renderer] of renderers) {
    // info 插件侧槽位名统一过映射层：同名放行、dsh 名转宿主名、未知名丢弃
    const mapped = mapPluginSlotId(slotId);
    if (!mapped) {
      unsupportedSlots.push(slotId);
      continue;
    }
    // info 声明了槽位集时只放行声明内的槽位，防止插件越界挂载到未声明的扩展点
    if (declared.size > 0 && !declared.has(mapped)) {
      unsupportedSlots.push(slotId);
      continue;
    }
    // info 双保险：映射结果必须在宿主词表内（HOST_SLOT_IDS）
    if (!HOST_SLOT_IDS.includes(mapped)) {
      unsupportedSlots.push(slotId);
      continue;
    }
    const registration: PluginSlotRegistration = {
      slotId: mapped,
      pluginId,
      ...(typeof descriptor.priority === 'number' ? { priority: descriptor.priority } : {}),
      renderer,
    };
    pluginDisposers.push(pluginSlotRegistry.register(registration));
    registeredSlots.push(mapped);
  }
  if (registeredSlots.length === 0) {
    return {
      ok: false,
      registeredSlots: [],
      unsupportedSlots,
      error: 'plugin-client-slots-not-declared',
    };
  }
  disposers.set(pluginId, pluginDisposers);
  return { ok: true, registeredSlots, unsupportedSlots };
}

/**
 * 注销某插件的全部槽位贡献
 *
 * @param pluginId 插件 id
 * @param ownerEpoch 调用方装配代次：早于该插件当前归属代次时让位（不回收他人贡献）
 * @returns 是否确有贡献被注销
 */
export function deactivatePluginClientSlots(pluginId: string, ownerEpoch?: number): boolean {
  const key = pluginId.trim();
  // info 代次让位：旧装配代次只回收自己那一代仍持有的贡献，不误删新代次已重建的入口
  if (typeof ownerEpoch === 'number') {
    const current = epochByPlugin.get(key);
    if (typeof current === 'number' && ownerEpoch < current) {
      return false;
    }
  }
  // info script 隔离域随插件回收（未并入注销清单的残留 realm 兜底清理）
  const realmDispose = realmDisposableByPlugin.get(key);
  if (realmDispose) {
    realmDispose();
    realmDisposableByPlugin.delete(key);
  }
  const list = disposers.get(key);
  let removed = false;
  if (list) {
    for (const dispose of list) {
      dispose();
    }
    disposers.delete(key);
    removed = true;
  }
  // info 无代次回收（清单收缩/工作区切换/新代次接管）同步清理归属代次，避免陈旧代次残留
  if (typeof ownerEpoch !== 'number') {
    epochByPlugin.delete(key);
  }
  // info 兜底：按插件回收注册表残留（并发交叠 / 未入注销清单的贡献），保证「注销即完全消失」
  if (pluginSlotRegistry.dispose(key) > 0) {
    removed = true;
  }
  // info dsh 客户端激活记录清理（模块定位缓存/诊断日志不跨工作区残留）
  forgetDshClientActivation(key);
  // info 模块求值缓存按入口 URL 回收：下次激活重新求值（取最新源码），源码缓存保留免往返
  const entryUrl = entryUrlByPlugin.get(key);
  if (entryUrl) {
    evictPluginClientModule(entryUrl);
    entryUrlByPlugin.delete(key);
  }
  return removed;
}

/**
 * 认领既有插件贡献到新装配代次（工作区切换局部沿用用）
 *
 * 新代次沿用上一代插件实例时调用：把贡献归属代次推进到新代次，
 * 使旧代次迟到的 `releaseActivated` 回收被代次围栏拦下、不误删已沿用贡献。
 *
 * @param pluginId 插件 id
 * @param ownerEpoch 新装配代次
 * @returns 是否确实认领到既有贡献（无贡献时调用方需重新激活）
 */
export function adoptPluginClientSlots(pluginId: string, ownerEpoch: number): boolean {
  const key = pluginId.trim();
  if (!disposers.has(key)) {
    return false;
  }
  const current = epochByPlugin.get(key);
  if (typeof current !== 'number' || ownerEpoch > current) {
    epochByPlugin.set(key, ownerEpoch);
  }
  return true;
}

/**
 * 批量回收「不在当前清单内」的插件贡献
 *
 * 新一代装配拿到入口清单后调用：清单里已删除的插件由上一代遗留的贡献在此清掉，
 * 清单内的插件保留旧贡献直到自己被重新激活（逐插件替换，避免闪空）。
 *
 * @param keepPluginIds 当前清单内的插件 id 集合
 * @returns 被回收的插件数量
 */
export function deactivatePluginClientSlotsExcept(keepPluginIds: ReadonlySet<string>): number {
  let removed = 0;
  /** 全部存在激活痕迹的插件 id（含代次归属/隔离域/串行链残留，避免只遍历 disposers 漏清） */
  const candidates = new Set<string>([
    ...disposers.keys(),
    ...epochByPlugin.keys(),
    ...realmDisposableByPlugin.keys(),
    ...activationChains.keys(),
  ]);
  for (const pluginId of candidates) {
    if (!keepPluginIds.has(pluginId)) {
      if (deactivatePluginClientSlots(pluginId)) {
        removed += 1;
      }
    }
  }
  return removed;
}

/** 测试用：清空全部激活记录（按插件回收槽位贡献） */
export function resetPluginClientSlotActivationsForTest(): void {
  for (const pluginId of [...disposers.keys()]) {
    deactivatePluginClientSlots(pluginId);
  }
  disposers.clear();
  activationChains.clear();
  epochByPlugin.clear();
  entryUrlByPlugin.clear();
  epochSeq = 0;
  // info 隔离域残留兜底回收（激活失败路径可能遗留）
  for (const dispose of realmDisposableByPlugin.values()) {
    dispose();
  }
  realmDisposableByPlugin.clear();
  resetDshClientActivationsForTest();
}
