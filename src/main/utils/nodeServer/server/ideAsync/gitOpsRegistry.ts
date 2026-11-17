/**
 * gitOpsRegistry — 扩展 git action 注册表。
 *
 * gitRpc 主 switch 保持稳定，按域拆分的 gitOps* 模块在导入时注册自己的 action，
 * 便于并行扩展后端能力而不改动主入口文件。
 */

import type { GitActionArgs, GitActionContext } from './gitActionKit';
import type { IdeGitRpcResp } from './gitRpc';
import { gitOpsStateHandlers } from './gitOpsState';
import { gitOpsTagsRemotesHandlers } from './gitOpsTagsRemotes';
import { gitOpsNetworkHandlers } from './gitOpsNetwork';
import { gitOpsDiffStashHandlers } from './gitOpsDiffStash';
import { gitOpsWorkspaceHandlers } from './gitOpsWorkspace';
import { gitOpsMergeHandlers } from './gitOpsMerge';
import { gitOpsInitHandlers } from './gitOpsInit';
import { gitIgnoreRpcHandlers } from './gitIgnoreRpc';
import { gitOpsSelectiveHandlers } from './gitOpsSelective';

/** 扩展 action 处理函数（上下文已解析并探测完成） */
export type GitExtendedActionHandler = (
	ctx: GitActionContext,
	args: GitActionArgs,
) => Promise<IdeGitRpcResp>;

/** action → 处理函数 */
const registry = new Map<string, GitExtendedActionHandler>();

// info 各域处理器在模块加载时统一登记，主入口无需感知具体 action 名单
registerGitExtendedActions(gitOpsStateHandlers);
registerGitExtendedActions(gitOpsTagsRemotesHandlers);
registerGitExtendedActions(gitOpsNetworkHandlers);
registerGitExtendedActions(gitOpsDiffStashHandlers);
registerGitExtendedActions(gitOpsWorkspaceHandlers);
registerGitExtendedActions(gitOpsMergeHandlers);
registerGitExtendedActions(gitOpsInitHandlers);
registerGitExtendedActions(gitIgnoreRpcHandlers);
registerGitExtendedActions(gitOpsSelectiveHandlers);

/** 注册一组扩展 action（同名重复注册以最后一次为准） */
export function registerGitExtendedActions(handlers: Record<string, GitExtendedActionHandler>): void {
	for (const [action, handler] of Object.entries(handlers)) {
		registry.set(action, handler);
	}
}

/** 是否为已注册的扩展 action */
export function isExtendedGitAction(action: string): boolean {
	return registry.has(action);
}

/** 执行扩展 action；未注册返回 undefined */
export function handleExtendedGitAction(
	action: string,
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> | undefined {
	const handler = registry.get(action);
	return handler ? handler(ctx, args) : undefined;
}
