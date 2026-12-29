/**
 * dshOfficialItemNavigation — 官方插件条目深链导航。
 *
 * 把插件管理区域带到前台并定位到条目详情：宿主中对应设置页的「生态 → 插件」标签，
 * 内置插件条目详情由 DshOfficialItemsSection 承担，因此通过待处理请求把落点传给
 * 尚未挂载的设置面板与条目区，保证关闭态、其它设置分区、其它生态标签下都能直达。
 */
import { PLUGIN_SETTINGS_OPEN_EVENT, pluginSlotRegistry } from './pluginSlotsCore';
import { getDshSettingsShellStore } from './dshRuntime/dshSettingsShellStore';

/** 一次官方条目定位请求（token 用于区分重复点击同一入口） */
export interface DshOfficialItemRequest {
  /** 官方条目的注册 id（plugins.item 的 entryId/cellKey） */
  readonly itemId: string;
  /** 请求序号：同一入口重复点击时也能让消费方感知到新请求 */
  readonly token: number;
}

/** 尚未被条目区消费的定位请求 */
let pending: DshOfficialItemRequest | null = null;

/** 请求序号自增源 */
let requestSequence = 0;

/** 定位请求订阅者集合 */
const listeners = new Set<() => void>();

/**
 * 取当前待处理的官方条目定位请求（useSyncExternalStore 快照）
 *
 * @returns 待处理请求；无请求时为 null
 */
export function getPendingDshOfficialItem(): DshOfficialItemRequest | null {
  return pending;
}

/**
 * 订阅官方条目定位请求变化
 *
 * @param listener 变化回调
 * @returns 取消订阅函数
 */
export function subscribeDshOfficialItem(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 广播定位请求变化
 */
function emit(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

/**
 * 发起一次官方条目定位请求
 *
 * @param itemId 官方条目的注册 id
 */
export function requestDshOfficialItem(itemId: string): void {
  if (!itemId) {
    return;
  }
  pending = { itemId, token: (requestSequence += 1) };
  emit();
}

/**
 * 条目区完成定位后清除对应请求（只清自己消费的那一次，避免误清后续新请求）
 *
 * @param token 定位请求的序号
 */
export function consumeDshOfficialItem(token: number): void {
  if (pending?.token !== token) {
    return;
  }
  pending = null;
  emit();
}

/**
 * 判断 id 是否指向插件注册的设置分区（settings.section）
 *
 * @param itemId 导航 id
 * @returns 命中已注册设置分区时为 true
 */
function isRegisteredSettingsSection(itemId: string): boolean {
  return pluginSlotRegistry.list('settings.section').some((registration) => {
    const id = registration.entryId ?? registration.cellKey ?? registration.options?.id ?? registration.pluginId;
    return id === itemId;
  });
}

/**
 * 打开并定位插件导航落点（已注册的设置分区或内置插件条目）
 *
 * @param itemId 设置分区 id 或官方条目 id（如 ui-cua）
 */
export function openDshPluginNavigationItem(itemId: string): void {
  if (!itemId) {
    return;
  }
  if (isRegisteredSettingsSection(itemId)) {
    // info 插件注册的 settings.section：直接经官方 settings shell store 打开并定位分区
    getDshSettingsShellStore().create().actions.openSection(itemId);
  } else {
    // info 官方条目（plugins.item）：打开设置并落「生态」，待处理请求驱动插件标签与条目详情
    requestDshOfficialItem(itemId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'ecosystem' } }));
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PLUGIN_SETTINGS_OPEN_EVENT, { detail: { sectionId: itemId } }));
  }
}

/**
 * 重置官方条目导航状态（测试用）
 */
export function resetDshOfficialItemNavigationForTest(): void {
  pending = null;
  requestSequence = 0;
  listeners.clear();
}
