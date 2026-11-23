/**
 * 草稿预览：把选中内容渲染为提交将写入的补丁，并交给预览格式化。
 */

import { renderChangePatch, type DiffRunner } from './selectiveCommitPatchCore';
import type { Draft } from './selectiveDraft';
import { formatPatchPreview } from './selectivePreviewCore';
import { readRepoIdentity } from './selectiveRepoCore';

/** 草稿预览输入 */
export interface DraftPreviewInput {
	draft: Draft;
	/** 工具输出列宽上限；0 表示不限制 */
	columns?: number;
	/** 可选差异执行器 */
	diffRunner?: DiffRunner;
}

/** 草稿预览结果 */
export interface DraftPreview {
	/** 选中内容的预览补丁 */
	diff: string;
	/** 预览覆盖的仓库相对路径 */
	paths: string[];
}

/** 把草稿选中内容渲染为预览补丁 */
export async function renderDraftPreview(input: DraftPreviewInput): Promise<DraftPreview> {
	const repo = await readRepoIdentity(input.draft.root);
	if (!repo) {
		throw new Error(`Not inside a git repository: ${input.draft.root}`);
	}
	const patches: string[] = [];
	const paths: string[] = [];
	for (const change of input.draft.selection()) {
		const patch = await renderChangePatch({
			root: repo.topLevel,
			head: input.draft.head,
			change,
			...(input.diffRunner ? { diffRunner: input.diffRunner } : {}),
		});
		if (!patch) {
			continue;
		}
		patches.push(patch);
		paths.push(change.path);
	}
	return {
		diff: formatPatchPreview(patches.join(''), input.columns ?? 0),
		paths,
	};
}
