/**
 * gitOpsMerge — SCM 合并编辑器后端 action。
 *
 * 读取冲突文件在索引中的三方内容（共同祖先 / 当前 / 传入）并返回符号标签，
 * 同时提供暂存已解决文件的能力；通过 gitOpsRegistry 注册，主入口按 action 分发。
 */

import { wsRelToRepoRel } from './gitCore';
import { runGit } from './gitRunCore';
import type { IdeGitRpcResp } from './gitRpc';
import type { GitExtendedActionHandler } from './gitOpsRegistry';
import {
	argAt,
	asRecord,
	asString,
	assertSafeRel,
	runGitAction,
	type GitActionArgs,
	type GitActionContext,
} from './gitActionKit';

/** 合并来源标识：操作名与传入侧符号名 */
interface MergeOrigin {
	/** 操作类型（Merge / Rebase / Cherry-pick / Revert），未识别为空串 */
	operation: string;
	/** 传入侧符号名（MERGE_HEAD 等），未识别为空串 */
	theirsLabel: string;
}

/** 判断仓库内某个伪引用是否存在（如 MERGE_HEAD / REBASE_HEAD） */
async function refExists(ctx: GitActionContext, ref: string): Promise<boolean> {
	const result = await runGit(ctx.topLevel, ['rev-parse', '--verify', ref], {
		rootKey: ctx.rootKey,
	});
	return result.ok;
}

/** 按标记文件识别当前合并操作，优先匹配 merge / cherry-pick / revert / rebase */
async function detectOrigin(ctx: GitActionContext): Promise<MergeOrigin> {
	if (await refExists(ctx, 'MERGE_HEAD')) {
		return { operation: 'Merge', theirsLabel: 'MERGE_HEAD' };
	}
	if (await refExists(ctx, 'CHERRY_PICK_HEAD')) {
		return { operation: 'Cherry-pick', theirsLabel: 'CHERRY_PICK_HEAD' };
	}
	if (await refExists(ctx, 'REVERT_HEAD')) {
		return { operation: 'Revert', theirsLabel: 'REVERT_HEAD' };
	}
	if (await refExists(ctx, 'REBASE_HEAD')) {
		return { operation: 'Rebase', theirsLabel: 'REBASE_HEAD' };
	}
	return { operation: '', theirsLabel: '' };
}

/** 读取索引指定阶段的内容；阶段缺失时返回 null（不抛错） */
async function readStage(
	ctx: GitActionContext,
	stage: 1 | 2 | 3,
	repoRel: string,
): Promise<string | null> {
	const result = await runGit(ctx.topLevel, ['show', `:${stage}:${repoRel}`], {
		rootKey: ctx.rootKey,
	});
	return result.ok ? result.stdout : null;
}

/** 将工作区相对路径安全转换为仓库相对路径；非法路径返回 null */
function toRepoRel(ctx: GitActionContext, rawRel: string): string | null {
	try {
		return wsRelToRepoRel(assertSafeRel(rawRel), ctx.cwd, ctx.topLevel);
	} catch {
		return null;
	}
}

/** 读取冲突文件三方阶段内容与标签（缺失阶段回退空串并标记 has* false） */
async function mergeStages(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	const repoRel = toRepoRel(ctx, asString(opts.rel));
	if (!repoRel) {
		return { ok: false, error: 'invalid-path' };
	}
	const origin = await detectOrigin(ctx);
	const [base, ours, theirs] = await Promise.all([
		readStage(ctx, 1, repoRel),
		readStage(ctx, 2, repoRel),
		readStage(ctx, 3, repoRel),
	]);
	return {
		ok: true,
		base: base ?? '',
		ours: ours ?? '',
		theirs: theirs ?? '',
		baseLabel: 'BASE',
		oursLabel: 'HEAD',
		theirsLabel: origin.theirsLabel,
		operation: origin.operation,
		hasBase: base !== null,
		hasOurs: ours !== null,
		hasTheirs: theirs !== null,
	};
}

/** 标记冲突文件已解决：暂存当前工作区内容 `git add -- <rel>` */
async function markResolved(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	const repoRel = toRepoRel(ctx, asString(opts.rel));
	if (!repoRel) {
		return { ok: false, error: 'invalid-path' };
	}
	return runGitAction(ctx, ['add', '--', repoRel]);
}

/** 按域注册的扩展 action 处理器 */
export const gitOpsMergeHandlers: Record<string, GitExtendedActionHandler> = {
	'git:mergeStages': mergeStages,
	'git:markResolved': markResolved,
};
