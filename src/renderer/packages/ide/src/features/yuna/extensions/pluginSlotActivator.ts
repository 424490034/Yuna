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
} from './pluginSlotsCore';
import { mapPluginSlotId } from './pluginSlotAliasMap';
import { loadPluginClientModule, fetchPluginClientSource, type PluginClientModule } from './pluginClientLoader';
import { activateDshClientModule, resetDshClientActivationsForTest } from './dshRuntime/dshClientActivator';
import { installDshModuleLoader, listDshPluginModuleIds, registerDshPlaceholderModules } from './dshRuntime/dshModuleRegistry';
import { executeDshScriptRealm } from './dshRuntime/dshScriptRealm';
import { setDshAssetContext } from './dshRuntime/dshModuleRegistry';

/** 单插件客户端清单（宿主侧读取后下发） */
export interface PluginClientDescriptor {
  /** 插件 id（回收与排序用） */
  pluginId: string;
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

/** script 隔离域资源回收（插件 id → realm dispose；激活成功并入插件注销清单） */
const realmDisposableByPlugin = new Map<string, () => void>();

/**
 * 读取模块导出的槽位组件映射
 *
 * 支持两种形态：
 *   - `slots: { [slotId]: (context) => ReactNode }`
 *   - `slots: { [slotId]: React.ComponentType }`（按函数直接当渲染器调用）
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
    if (typeof slotId === 'string' && slotId.trim() && typeof renderer === 'function') {
      out.set(slotId.trim(), renderer as (context: PluginSlotContext) => unknown);
    }
  }
  return out;
}

/**
 * 激活单个插件的客户端槽位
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
  // info 重复激活先回收旧贡献，保证幂等（插件热更新场景）
  deactivatePluginClientSlots(pluginId);

  // info dsh bundle 在求值期自注册（window.__ModuleLoader__.load），模块壳必须在求值前就绪；
  //      同时快照求值前模块 id：activateDshClientModule 依赖该差集定位 bundle 模块
  installDshModuleLoader();
  // info 官方 dsh.client.inject/external 消费（U7）：声明的官方 client 模块按占位入共享依赖表
  //      （宿主等价物或空占位），bundle 的 require 不再因「未声明的官方模块」抛 dsh-module-not-found。
  //      裸名与 <pkg>/client 两种形态都注册（官方 external 允许子路径请求）
  registerDshPlaceholderModules([...(descriptor.inject ?? []), ...(descriptor.external ?? [])]);
  // info U-assets：注入包资产解析上下文（require.asset 把包内引用翻译成宿主分发 URL）
  const entryInstallDir = new URL(descriptor.entryUrl).searchParams.get('installDir');
  if (entryInstallDir && descriptor.baseUrl) {
    setDshAssetContext(pluginId, { installDir: entryInstallDir, baseUrl: descriptor.baseUrl });
  }
  const dshKnownBefore = new Set(listDshPluginModuleIds());

  // info U-isolation script 域（官方 PackageRealms 同构）：隔离包 bundle 在独立
  //      iframe realm 内求值（factory 注册落共享 __ModuleLoader__），主页面不执行
  //      其脚本；realm 失败降级主页面求值（功能正常性优先，官方不回退语义已记录差异）。
  //      隔离包经 realm 求值后 loadPluginClientModule 仍会 Blob 重求值同源码——注册幂等
  //      （重复注册同 id 抛错会被差集判定吞掉），故隔离包此处求值仅为隔离语义存在性
  const wantsRealm = descriptor.isolation === 'script' || descriptor.isolation === 'scriptandstyle';
  if (wantsRealm) {
    const realmSource = await fetchPluginClientSource(descriptor.entryUrl);
    if (realmSource !== null) {
      const realm = await executeDshScriptRealm(pluginId, realmSource);
      if (!realm.ok) {
        console.warn(`[dsh-realm] ${pluginId} 隔离执行失败，降级主页面求值`, realm.error);
      } else if (realm.dispose) {
        realmDisposableByPlugin.set(pluginId, realm.dispose);
      }
    }
  }

  const loaded = await loadPluginClientModule(descriptor.entryUrl);
  if (!loaded.ok || !loaded.module) {
    return { ok: false, registeredSlots: [], error: loaded.error ?? 'plugin-client-load-failed' };
  }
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
    const dsh = await activateDshClientModule(pluginId, descriptor.entryUrl, dshKnownBefore);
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
 * @returns 是否确有贡献被注销
 */
export function deactivatePluginClientSlots(pluginId: string): boolean {
  const key = pluginId.trim();
  // info script 隔离域随插件回收（未并入注销清单的残留 realm 兜底清理）
  const realmDispose = realmDisposableByPlugin.get(key);
  if (realmDispose) {
    realmDispose();
    realmDisposableByPlugin.delete(key);
  }
  const list = disposers.get(key);
  if (!list) {
    // info 未登记过也回收一次注册表，兜底插件自行注册的贡献
    return pluginSlotRegistry.dispose(key) > 0;
  }
  for (const dispose of list) {
    dispose();
  }
  disposers.delete(key);
  return true;
}

/** 测试用：清空全部激活记录（按插件回收槽位贡献） */
export function resetPluginClientSlotActivationsForTest(): void {
  for (const pluginId of [...disposers.keys()]) {
    deactivatePluginClientSlots(pluginId);
  }
  disposers.clear();
  // info 隔离域残留兜底回收（激活失败路径可能遗留）
  for (const dispose of realmDisposableByPlugin.values()) {
    dispose();
  }
  realmDisposableByPlugin.clear();
  resetDshClientActivationsForTest();
}
