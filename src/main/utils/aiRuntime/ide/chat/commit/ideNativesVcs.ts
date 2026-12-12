/**
 * 主进程原生 Git 引擎适配层：能力探测、增量能力断言、原生错误归一与仓库包装。
 *
 * 加载与错误映射分别见 ideNativesVcsLoader / ideNativesVcsErrors，类型见 ideNativesVcsTypes。
 * git://log / git://show / git://diff 在使用增量能力前应先调用对应断言。
 */

import { mapNativeError, unavailable } from './ideNativesVcsErrors';
import { loadIdeNatives } from './ideNativesVcsLoader';
import type { PiVcsGitDiscoverOptions, PiVcsRepo } from './ideNativesVcsTypes';

export * from './ideNativesVcsTypes';
export * from './ideNativesVcsErrors';
export * from './ideNativesVcsLoader';

/** 选择性提交流程依赖的核心能力 */
const CORE_CAPABILITIES = [
	'commitReconciled',
	'diffBlobs',
	'operationKind',
	'readTreeKeepingSparse',
	'applyPatch',
] as const;

/** git://log 与 git://show 依赖的增量读取能力 */
const READ_CAPABILITIES = ['logCommits', 'treeEntryInfo', 'readTreeDir', 'readTreeBlob'] as const;

/** git://diff 依赖的差异能力 */
const DIFF_CAPABILITIES = ['diffText', 'numstat'] as const;

/** 断言给定方法名均以函数形态存在，缺失即硬失败 */
function assertMethods(repo: PiVcsRepo, names: readonly string[]): void {
	const candidate = repo as unknown as Record<string, unknown>;
	for (const name of names) {
		if (typeof candidate[name] !== 'function') throw unavailable(`原生 Git 能力缺失（${name}）`);
	}
}

/** 校验核心能力与版本缺口，缺失时硬失败 */
export function assertRepoCapabilities(repo: PiVcsRepo): void {
	assertMethods(repo, CORE_CAPABILITIES);
}

/** 校验增量读取能力，缺失时硬失败（供 git://log / git://show 调用） */
export function assertVcsReadCapabilities(repo: PiVcsRepo): void {
	assertMethods(repo, READ_CAPABILITIES);
}

/** 校验差异能力，缺失时硬失败（供 git://diff 调用） */
export function assertVcsDiffCapabilities(repo: PiVcsRepo): void {
	assertMethods(repo, DIFF_CAPABILITIES);
}

/** 包装仓库方法并统一映射原生错误 */
function wrapRepo(repo: PiVcsRepo): PiVcsRepo {
	const wrap = <T>(run: () => Promise<T>): Promise<T> =>
		run().catch((error: unknown) => {
			throw mapNativeError(error);
		});
	const wrapped: PiVcsRepo = {
		commitReconciled: (message, options, selection, signal) =>
			wrap(() => repo.commitReconciled(message, options, selection, signal)),
		diffBlobs: (change, binary, signal) => wrap(() => repo.diffBlobs(change, binary, signal)),
		operationKind: (signal) => wrap(() => repo.operationKind(signal)),
		readTreeKeepingSparse: (treeish, indexPath, signal) =>
			wrap(() => repo.readTreeKeepingSparse(treeish, indexPath, signal)),
		applyPatch: (patch, options, signal) => wrap(() => repo.applyPatch(patch, options, signal)),
	};
	// info 仅包装原生实际提供的增量方法，缺失时保持 undefined 由调用方断言
	if (typeof repo.logCommits === 'function') {
		wrapped.logCommits = (options, signal) => wrap(() => repo.logCommits!(options, signal));
	}
	if (typeof repo.treeEntryInfo === 'function') {
		wrapped.treeEntryInfo = (rev, entryPath, signal) => wrap(() => repo.treeEntryInfo!(rev, entryPath, signal));
	}
	if (typeof repo.readTreeDir === 'function') {
		wrapped.readTreeDir = (rev, dirPath, signal) => wrap(() => repo.readTreeDir!(rev, dirPath, signal));
	}
	if (typeof repo.readTreeBlob === 'function') {
		wrapped.readTreeBlob = (rev, blobPath, maxBytes, signal) =>
			wrap(() => repo.readTreeBlob!(rev, blobPath, maxBytes, signal));
	}
	if (typeof repo.diffText === 'function') {
		wrapped.diffText = (options, signal) => wrap(() => repo.diffText!(options, signal));
	}
	if (typeof repo.numstat === 'function') {
		wrapped.numstat = (options, signal) => wrap(() => repo.numstat!(options, signal));
	}
	return wrapped;
}

/** 发现并包装仓库；不在仓库内返回 null */
export async function openPiVcsRepo(
	dir: string,
	options?: PiVcsGitDiscoverOptions,
): Promise<PiVcsRepo | null> {
	const natives = await loadIdeNatives();
	const repo = natives.vcsGitDiscover(dir, options);
	if (!repo) return null;
	assertRepoCapabilities(repo);
	return wrapRepo(repo);
}
