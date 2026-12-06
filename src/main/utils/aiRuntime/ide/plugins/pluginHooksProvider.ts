/**
 * pluginHooksProvider — 插件钩子接入工作区钩子服务
 *
 * 口径：
 * - 插件钩子转换为 hooksService 归一化条目，与 `.yuna/hooks.json` 合并参与审批；
 * - 归属工作流的钩子（workflowId 非空）只在该工作流已初始化时才并入，
 *   实现「工作流未启用则其守卫钩子也不生效」的门控；
 * - 任一插件读取失败降级为空集合，不影响工作区钩子；
 * - 仅供 hooksService 通过 Provider 注入消费，避免反向依赖。
 */

import type { HookConfigEntry } from '../hooks/hooksConfigCore';
import { getPluginRuntimeState } from './pluginRuntimeService';
import { readWorkspaceWorkflowEntries } from './workflow/workflowRuntimeList';

/** 把插件钩子贡献转为钩子服务配置条目 */
export function toHookConfigEntries(workspaceRoot: string | null): Promise<HookConfigEntry[]> {
  return getPluginRuntimeState(workspaceRoot)
    .then((state) => {
      // info 工作流门控：仅在对应工作流已初始化时放行其钩子
      const initializedIds = new Set(
        readWorkspaceWorkflowEntries(workspaceRoot).map((entry) => entry.id),
      );
      return state.hooks
        .filter((hook) => !hook.workflowId || initializedIds.has(hook.workflowId))
        .map((hook) => ({
          name: hook.name,
          kind: hook.kind,
          matcher: hook.matcher,
          command: hook.command,
          timeoutMs: hook.timeoutMs,
          enabled: hook.enabled,
        }));
    })
    .catch(() => []);
}
