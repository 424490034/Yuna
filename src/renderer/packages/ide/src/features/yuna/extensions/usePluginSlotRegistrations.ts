/**
 * usePluginSlotRegistrations — 槽位注册项响应式读取 hook（渲染层）。
 *
 * 让宿主装饰位（如右侧栏 rail 动态插件 tab）以 React 响应式口径读取
 * 某槽位的注册项列表：插件异步激活/注销后自动刷新，无需宿主主动重渲染。
 */
import { useMemo, useSyncExternalStore } from 'react';

import {
  pluginSlotRegistry,
  type PluginSlotRegistration,
} from './pluginSlotsCore';

/**
 * 订阅某槽位的全部注册项（按优先级与注册序排序）
 *
 * @param slotId 槽位 id
 * @returns 排序后的注册项列表（注册表变更时重新读取并返回新引用）
 */
export function usePluginSlotRegistrations(slotId: string): PluginSlotRegistration[] {
  // info 订阅注册表版本号：注册/注销都会递增版本并触发本组件重渲染
  const version = useSyncExternalStore(
    pluginSlotRegistry.subscribe,
    pluginSlotRegistry.getVersion,
    pluginSlotRegistry.getVersion,
  );
  // info 以版本号为依赖读取注册项：版本变化时返回新数组，驱动装饰位刷新
  //      （回调内消费 version 以满足 exhaustive-deps：版本号即本 memo 的失效信号）
  return useMemo(() => {
    void version;
    return pluginSlotRegistry.list(slotId);
  }, [slotId, version]);
}
