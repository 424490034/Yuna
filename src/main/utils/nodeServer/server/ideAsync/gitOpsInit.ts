/**
 * gitOpsInit — 仓库初始化扩展 action。
 *
 * 面向尚无 .git 的工作区目录：校验目录存在后执行 `git init`，
 * 并回传初始化后的当前分支短名（首次提交前可能为空串）。
 */

import fs from 'node:fs/promises';
import { gitFailureResp, type GitActionContext } from './gitActionKit';
import { runGit } from './gitRunCore';
import type { GitExtendedActionHandler } from './gitOpsRegistry';
import type { IdeGitRpcResp } from './gitRpc';

/** 初始化仓库：已存在仓库短路，否则 git init 后回报分支 */
async function initializeRepository(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	// info 目录不存在或不是目录时直接拒绝，避免在错误位置创建 .git
	let isDirectory = false;
	try {
		const stat = await fs.stat(ctx.cwd);
		isDirectory = stat.isDirectory();
	} catch {
		isDirectory = false;
	}
	if (!isDirectory) {
		return { ok: false, error: 'invalid-path' };
	}
	// info 已有仓库时不再重复 init，交由渲染层提示用户重新扫描
	const probe = await runGit(ctx.cwd, ['rev-parse', '--git-dir'], { rootKey: ctx.rootKey });
	if (probe.ok) {
		return { ok: false, error: 'already-a-repository' };
	}
	const init = await runGit(ctx.cwd, ['init'], { network: false, rootKey: ctx.rootKey });
	if (!init.ok) {
		return gitFailureResp(init);
	}
	// info 首次提交前 symbolic-ref 可能失败，此时分支按空串回报
	const branchRef = await runGit(ctx.cwd, ['symbolic-ref', '--short', 'HEAD'], {
		rootKey: ctx.rootKey,
	});
	const branch = branchRef.ok ? branchRef.stdout.trim() : '';
	return { ok: true, branch };
}

/** 仓库初始化类扩展 action 注册表 */
export const gitOpsInitHandlers: Record<string, GitExtendedActionHandler> = {
	'git:initializeRepository': initializeRepository,
};
