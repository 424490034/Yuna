/**
 * pluginHooksProvider — 插件钩子接入工作区钩子服务
 *
 * 口径：
 * - 插件钩子转换为 hooksService 归一化条目，与 `.yuna/hooks.json` 合并参与审批；
 * - 任一插件读取失败降级为空集合，不影响工作区钩子；
 * - 仅供 hooksService 通过 Provider 注入消费，避免反向依赖。
 */

import type { HookConfigEntry } from '../hooks/hooksConfigCore';
import { getPluginRuntimeState } from './pluginRuntimeService';

/** 把插件钩子贡献转为钩子服务配置条目 */
export function toHookConfigEntries(workspaceRoot: string | null): Promise<HookConfigEntry[]> {
  return getPluginRuntimeState(workspaceRoot)
    .then((state) =>
      state.hooks.map((hook) => ({
        name: hook.name,
        kind: hook.kind,
        matcher: hook.matcher,
        command: hook.command,
        timeoutMs: hook.timeoutMs,
        enabled: hook.enabled,
      })),
    )
    .catch(() => []);
}
