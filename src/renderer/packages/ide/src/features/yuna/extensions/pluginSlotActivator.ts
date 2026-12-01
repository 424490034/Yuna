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
  pluginSlotRegistry,
  type PluginSlotContext,
  type PluginSlotRegistration,
} from './pluginSlotsCore';
import { loadPluginClientModule, type PluginClientModule } from './pluginClientLoader';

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
}

/** 激活结果 */
export interface PluginSlotActivationResult {
  /** 是否激活成功 */
  ok: boolean;
  /** 已登记的槽位 id */
  registeredSlots: string[];
  /** 失败原因 */
  error?: string;
}

/** 已激活插件的注销函数（插件 id → 注销全部槽位贡献） */
const disposers = new Map<string, Array<() => void>>();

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

  const loaded = await loadPluginClientModule(descriptor.entryUrl);
  if (!loaded.ok || !loaded.module) {
    return { ok: false, registeredSlots: [], error: loaded.error ?? 'plugin-client-load-failed' };
  }

  const renderers = readSlotRenderers(loaded.module);
  if (renderers.size === 0) {
    return { ok: false, registeredSlots: [], error: 'plugin-client-no-slots' };
  }

  const declared = new Set((descriptor.declaredSlots ?? []).map((item) => item.trim()));
  const registeredSlots: string[] = [];
  const pluginDisposers: Array<() => void> = [];
  for (const [slotId, renderer] of renderers) {
    // info 声明了槽位集时只放行声明内的槽位，防止插件越界挂载到未声明的扩展点
    if (declared.size > 0 && !declared.has(slotId)) {
      continue;
    }
    const registration: PluginSlotRegistration = {
      slotId,
      pluginId,
      ...(typeof descriptor.priority === 'number' ? { priority: descriptor.priority } : {}),
      renderer,
    };
    pluginDisposers.push(pluginSlotRegistry.register(registration));
    registeredSlots.push(slotId);
  }
  if (registeredSlots.length === 0) {
    return { ok: false, registeredSlots: [], error: 'plugin-client-slots-not-declared' };
  }
  disposers.set(pluginId, pluginDisposers);
  return { ok: true, registeredSlots };
}

/**
 * 注销某插件的全部槽位贡献
 *
 * @param pluginId 插件 id
 * @returns 是否确有贡献被注销
 */
export function deactivatePluginClientSlots(pluginId: string): boolean {
  const list = disposers.get(pluginId.trim());
  if (!list) {
    // info 未登记过也回收一次注册表，兜底插件自行注册的贡献
    return pluginSlotRegistry.dispose(pluginId.trim()) > 0;
  }
  for (const dispose of list) {
    dispose();
  }
  disposers.delete(pluginId.trim());
  return true;
}

/** 测试用：清空全部激活记录（按插件回收槽位贡献） */
export function resetPluginClientSlotActivationsForTest(): void {
  for (const pluginId of [...disposers.keys()]) {
    deactivatePluginClientSlots(pluginId);
  }
  disposers.clear();
}
