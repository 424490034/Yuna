/**
 * gitRpcWriteActions 鈥?SCM 鍐欐搷浣?action 瀹炵幇锛坰tageFile/unstage/clean/pull/fetch/
 * undoCommit/鍒嗘敮绠＄悊/stash 绯?cherry-pick/revert/琛岀骇鏆傚瓨锛夈€? *
 * 鐢?gitRpc.ts 涓?switch 鍦ㄨВ鏋愬苟鎺㈡祴 git 涓婁笅鏂囧悗钖勫鎵樿皟鐢紱git 鍛戒护鍧囦负鏁扮粍寮? * spawn锛堜笉缁?shell锛夛紝ref/鍒嗘敮/璺緞鍏ュ弬缁?gitCore 鐧藉悕鍗曟牎楠岋紝rootKey 澶氭牴璺敱鐢辫皟鐢ㄦ柟瀹屾垚銆? */

import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { assertSafeBranchSegment, wsRelToRepoRel } from './gitCore';
import { applySelectedChanges, serializeLines, type LineChangeLike } from './stagingCore';
import { runGit, readableError } from './gitRunCore';
import type { IdeGitRpcResp } from './gitRpc';
import {
	argAt,
	asString,
	assertSafeRel,
	gitFailureResp,
	runGitAction,
	type GitActionArgs,
	type GitActionContext,
} from './gitActionKit';

// info 鍏煎鏃㈡湁璋冪敤鏂癸細涓婁笅鏂囦笌澶辫触鍝嶅簲鐨勫叕寮€鍏ュ彛淇濇寔鍦ㄥ師妯″潡
export { gitFailureResp };
export type { GitActionContext };

type Args = GitActionArgs;

/** 鍗曟枃浠舵殏瀛橈細`git add -- <rel>` */
export async function stageFile(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const rel = assertSafeRel(asString(argAt(args, 0)));
	const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
	return runGitAction(ctx, ['add', '--', repoRel]);
}

/** 鍙栨秷鏆傚瓨锛氬崟鏂囦欢 `git reset HEAD -- <rel>`锛涘叏閮?`git reset HEAD` */
export async function unstage(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const rel = asString(argAt(args, 0)).trim();
	if (!rel) {
		return runGitAction(ctx, ['reset', 'HEAD']);
	}
	const safe = assertSafeRel(rel);
	return runGitAction(ctx, ['reset', 'HEAD', '--', wsRelToRepoRel(safe, ctx.cwd, ctx.topLevel)]);
}

/**
 * 涓㈠純宸ヤ綔鍖烘洿鏀癸細tracked 鏂囦欢 `git checkout -- <rel>` 鎭㈠ index 鐗堟湰锛? * untracked/鏈窡韪枃浠剁敤 `git clean -fd -- <rel>` 鍒犻櫎銆俛ll=true 鏃跺鏁翠釜浠撳簱缁勫悎鎵ц銆? * dir 妯″紡锛坅rgs[2]==='dir'锛変綔鐢ㄤ簬鐩綍锛歝heckout 鎭㈠宸茶窡韪?+ clean 娓呯悊鏈窡韪? * 锛堢洰褰曚笅甯告贩鍚堜袱绫诲彉鏇达紝鍗?checkout 浼氭畫鐣欐湭璺熻釜鏂囦欢锛夈€? */
export async function clean(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const all = argAt(args, 1) === true;
	if (all) {
		const co = await runGitAction(ctx, ['checkout', '--', '.']);
		if (!co.ok) {
			return co;
		}
		return runGitAction(ctx, ['clean', '-fd']);
	}
	const rel = assertSafeRel(asString(argAt(args, 0)));
	const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
	// info 鐩綍妯″紡锛氫袱姝ョ粍鍚堟墽琛岋紱checkout 鏈懡涓紙绾湭璺熻釜鐩綍锛夊睘姝ｅ父鎬侊紝浠?clean 缁撴灉涓哄噯
	if (argAt(args, 2) === 'dir') {
		const co = await runGitAction(ctx, ['checkout', '--', repoRel]);
		const coMissed = !co.ok && /did not match any file/i.test(String(co.detail ?? ''));
		const cl = await runGitAction(ctx, ['clean', '-fd', '--', repoRel]);
		if (!cl.ok) {
			return cl;
		}
		return co.ok || coMissed ? { ok: true } : co;
	}
	const co = await runGitAction(ctx, ['checkout', '--', repoRel]);
	// info checkout 瀵?untracked 鏂囦欢鎶?pathspec 鏈懡涓細灞炴甯告€侊紝鏀硅蛋 clean 鍒犻櫎
	if (!co.ok && /did not match any file/i.test(String(co.detail ?? ''))) {
		return runGitAction(ctx, ['clean', '-fd', '--', repoRel]);
	}
	return co;
}

/** 鎷夊彇锛堣姹傚凡寤虹珛涓婃父鍒嗘敮锛涙棤涓婃父鏄惧紡鎶ラ敊鐢辨覆鏌撳眰寮曞锛?*/
export async function pull(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	const up = await runGit(ctx.cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], {
		rootKey: ctx.rootKey,
	});
	if (!up.ok) {
		return { ok: false, error: 'no-upstream', message: readableError(up.stderr) };
	}
	return runGitAction(ctx, ['pull', '--no-rebase'], true);
}

/** 鎶撳彇鍏ㄩ儴杩滅骞舵竻鐞嗗け鏁堝紩鐢?*/
export async function fetch(ctx: GitActionContext, silent = false): Promise<IdeGitRpcResp> {
	const r = await runGit(ctx.cwd, ['fetch', '--all', '--prune'], {
		network: true,
		rootKey: ctx.rootKey,
		silent,
	});
	return r.ok ? { ok: true } : gitFailureResp(r);
}

/** 鎾ら攢涓婃鎻愪氦锛坰oft reset锛氬彉鏇村洖鍒版殏瀛樺尯锛涚┖浠撳簱/鏃犳彁浜ゆ椂鏄惧紡鎶ラ敊锛?*/
export async function undoCommit(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	const head = await runGit(ctx.cwd, ['rev-parse', '--verify', 'HEAD'], { rootKey: ctx.rootKey });
	if (!head.ok) {
		return { ok: false, error: 'no-commit', message: readableError(head.stderr) };
	}
	// info reset 鍓嶆崟鑾疯鎾ら攢鎻愪氦鐨勫畬鏁翠俊鎭紙鎴愬姛鍚庨殢鍝嶅簲鍥炰紶锛屼緵鎻愪氦杈撳叆妗嗗洖濉級
	const msg = await runGit(ctx.cwd, ['log', '-1', '--format=%B'], { rootKey: ctx.rootKey });
	const reset = await runGitAction(ctx, ['reset', '--soft', 'HEAD~1']);
	if (!reset.ok) {
		return reset;
	}
	// info 璇诲彇澶辫触涓嶉樆鏂挙閿€锛坈ommitMessage 绌轰覆鏃跺墠绔烦杩囧洖濉級
	return { ...reset, commitMessage: msg.ok ? msg.stdout.replace(/\s+$/, '') : '' };
}

/** 鍒犻櫎鏈湴鍒嗘敮锛坒orce=true 鐢?-D锛屽墠绔鏈悎骞跺垎鏀仛浜屾纭鍚庝紶鍏ワ級 */
export async function deleteBranch(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const name = assertSafeBranchSegment(asString(argAt(args, 0)));
	const force = argAt(args, 1) === true;
	return runGitAction(ctx, ['branch', force ? '-D' : '-d', name]);
}

/** 閲嶅懡鍚嶆湰鍦板垎鏀?*/
export async function renameBranch(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const oldName = assertSafeBranchSegment(asString(argAt(args, 0)));
	const newName = assertSafeBranchSegment(asString(argAt(args, 1)));
	return runGitAction(ctx, ['branch', '-m', oldName, newName]);
}

/** stash 鍒楄〃锛坄git stash list --format`锛沬ndex 涓?drop/pop 鎵€闇€鐨?stash@{n} 搴忓彿锛?*/
export async function stashList(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	const r = await runGit(ctx.cwd, ['stash', 'list', '--format=%gd%x1f%ci%x1f%s'], { rootKey: ctx.rootKey });
	if (!r.ok) {
		return gitFailureResp(r);
	}
	const items = r.stdout
		.split(/\r?\n/)
		.filter(Boolean)
		.map((line, index) => {
			const [ref, date, message] = line.split('\x1f');
			return {
				index,
				ref: ref ?? `stash@{${index}}`,
				date: date ?? '',
				message: message ?? '',
			};
		});
	return { ok: true, items };
}

/** 鏆傚瓨褰撳墠鏇存敼鍏?stash锛堝彲閫?message锛?*/
export async function stash(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const message = asString(argAt(args, 0)).trim();
	return runGitAction(ctx, message ? ['stash', 'push', '-m', message] : ['stash']);
}

/** 寮瑰嚭鎸囧畾 stash锛堥粯璁ゆ渶鏂帮級 */
export async function stashPop(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const index = typeof argAt(args, 0) === 'number' ? (argAt(args, 0) as number) : 0;
	return runGitAction(ctx, ['stash', 'pop', `stash@{${index}}`]);
}

/** 涓㈠純鎸囧畾 stash锛堥粯璁ゆ渶鏂帮級 */
export async function stashDrop(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const index = typeof argAt(args, 0) === 'number' ? (argAt(args, 0) as number) : 0;
	return runGitAction(ctx, ['stash', 'drop', `stash@{${index}}`]);
}

/** cherry-pick 鎸囧畾鎻愪氦锛堝啿绐佽繑鍥?conflict 閿欒鐮佷笌鏂囦欢鍒楄〃锛?*/
export async function cherryPick(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const hash = assertSafeBranchSegment(asString(argAt(args, 0)));
	return runGitAction(ctx, ['cherry-pick', hash]);
}

/** revert 鎸囧畾鎻愪氦锛堣嚜鍔ㄧ敓鎴?revert 鎻愪氦锛涘啿绐佽繑鍥?conflict 閿欒鐮侊級 */
export async function revertCommit(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const hash = assertSafeBranchSegment(asString(argAt(args, 0)));
	return runGitAction(ctx, ['revert', '--no-edit', hash]);
}

/**
 * 琛岀骇鏆傚瓨/鎾ら攢锛氬墠绔紙Monaco diff editor锛変紶 original锛圚EAD/index 鐗堟湰锛変笌 modified
 * 锛堝伐浣滃尯鐗堟湰锛夊唴瀹广€侀€愬潡琛屽彉鏇翠笌閫夊尯锛涙湰鍑芥暟鎶婇€夊尯鍐呮敼鍔ㄥ簲鐢ㄥ埌 original 寰楀埌鏂? * index 鍐呭锛岀粡 `git hash-object -w` 鍐欏叆瀵硅薄搴撳悗 `git update-index --cacheinfo` 鏇存柊鏆傚瓨鍖恒€? */
export async function stageRange(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const payloadRaw = argAt(args, 0);
	const payload = (payloadRaw && typeof payloadRaw === 'object' ? payloadRaw : {}) as {
		rel?: unknown;
		originalContent?: unknown;
		modifiedContent?: unknown;
		changes?: unknown;
		selection?: unknown;
	};
	const rel = assertSafeRel(asString(payload.rel));
	const originalContent = asString(payload.originalContent);
	const modifiedContent = asString(payload.modifiedContent);
	const changesRaw = Array.isArray(payload.changes) ? payload.changes : [];
	const selectionRaw = (payload.selection && typeof payload.selection === 'object' ? payload.selection : {}) as {
		start?: unknown;
		end?: unknown;
	};
	const selection = {
		start: typeof selectionRaw.start === 'number' ? selectionRaw.start : 1,
		end: typeof selectionRaw.end === 'number' ? selectionRaw.end : 1,
	};
	const changes: LineChangeLike[] = changesRaw
		.filter((c): c is LineChangeLike => !!c && typeof c === 'object')
		.map((c) => ({
			originalStart: typeof c.originalStart === 'number' ? c.originalStart : 1,
			originalLength: typeof c.originalLength === 'number' ? c.originalLength : 0,
			modifiedStart: typeof c.modifiedStart === 'number' ? c.modifiedStart : 1,
			modifiedLength: typeof c.modifiedLength === 'number' ? c.modifiedLength : 0,
		}));
	const newLines = applySelectedChanges(
		originalContent.split('\n'),
		modifiedContent.split('\n'),
		changes,
		selection,
	);
	const blob = serializeLines(newLines, originalContent.endsWith('\n') || originalContent === '');
	// info 鍐欎复鏃舵枃浠剁粡 hash-object 鍏ュ璞″簱锛坋xecFile 鏃?stdin锛涗复鏃舵枃浠剁敤鍚庡嵆鍒狅級
	const tmpFile = path.join(os.tmpdir(), `yuna-stage-${Date.now()}-${Math.random().toString(36).slice(2)}`);
	try {
		await fs.writeFile(tmpFile, blob, 'utf-8');
		const hash = await runGit(ctx.cwd, ['hash-object', '-w', tmpFile], { rootKey: ctx.rootKey });
		if (!hash.ok) {
			return gitFailureResp(hash);
		}
		const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
		const update = await runGit(
			ctx.cwd,
			['update-index', '--cacheinfo', `100644,${hash.stdout.trim()},${repoRel}`],
			{ rootKey: ctx.rootKey },
		);
		if (!update.ok) {
			return gitFailureResp(update);
		}
		return { ok: true };
	} finally {
		await fs.rm(tmpFile, { force: true });
	}
}
