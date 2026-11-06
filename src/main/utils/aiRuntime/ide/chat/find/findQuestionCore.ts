/**
 * findQuestionCore — find 级联的三类判官请求（文件名 / 草图 / 完整片段）
 *
 * 请求形状判官请求统一口径：共享 state + 每个条目一个 noul
 * 问题，question id 用 `eNNN` / `pNN`，判官按 id 独立给 0/1 或概率。
 */

import type { FindWindow } from '../tools/findCore';
import type { FindFileEntry } from './findTreeCore';
import { renderFindTree } from './findTreeCore';
import { plainContent } from './findPassagesCore';

/** noul 问题（yes/no 概率） */
export interface FindNoulQuestion {
	/** 题型固定 noul */
	type: 'noul';
	/** 问题指令 */
	instructions: string;
}

/** 单个判官请求 */
export interface FindJudgeRequest {
	/** JSON state（键按字典序输出） */
	state: Record<string, unknown>;
	/** id → noul 问题 */
	questions: Record<string, FindNoulQuestion>;
}

/** 草图卡片 */
export interface FindSketchCard {
	/** 文件键（f0/f1…） */
	fileKey: string;
	/** 文件相对路径 */
	rel: string;
	/** 预算内逐字草图 */
	sketch: string;
}

/** 任务说明（统一文案） */
const TASK =
	'Semantic grep over a source tree: locate files whose content matches the search description. Entries are judged by name, size, position in the tree, and (for folders) a sample of what they contain.';

/** 树格式说明（统一文案） */
const TREE_FORMAT =
	'`tree` is a directory listing. Lines starting with # are headers: `# dir/` is a folder; more #s means deeper nesting under the header above; a header may fold several levels (`# a/b/c/`). Every judgeable entry carries a tag like e017 right after the #s: files as `e017 name (size)`, folders as `e017 name/ — N entries: sample of names`. Untagged header lines are only structure.';

/** 文件判据 */
const FILE_CRITERIA = {
	no: 'The file is unrelated by name and location; generated executable implementation can still be relevant.',
	yes: 'A file at this path plausibly contains code, text, or data matching the search.',
};

/** 目录判据 */
const FOLDER_CRITERIA = {
	no: "Nothing about the folder's name, location, or sampled contents suggests it holds a match.",
	yes: 'The folder plausibly contains, at any depth, at least one file matching the search.',
};

/** 草图判据 */
const SKETCH_CRITERIA = {
	no: 'Unrelated code; mere mentions, declarations, call sites, tests or configuration without implementation.',
	yes: 'Likely substantive implementation, definition or explanation of any part of the requested behavior. A matching helper for one step counts. Excerpts omit most source: favor recall.',
};

/** 完整片段判据 */
const PASSAGE_CRITERIA = {
	no: 'This passage only mentions, calls, imports, tests, or configures the subject, or contains unrelated code sharing keywords.',
	yes: 'This passage contains an implementation, definition, or substantive explanation of an important part of the search. A helper implementing one requested step counts even when other steps are elsewhere.',
};

/** 第 i 个文件条目的 question id */
export function entryKey(i: number): string {
	return `e${String(i).padStart(3, '0')}`;
}

/** 第 k 个片段的 question id */
export function passageKey(k: number): string {
	return `p${String(k).padStart(2, '0')}`;
}

/** 按字典序复制对象键 */
function sorted<T>(record: Record<string, T>): Record<string, T> {
	const out: Record<string, T> = {};
	for (const key of Object.keys(record).sort()) {
		out[key] = record[key] as T;
	}
	return out;
}

/** 替换问题模板占位符 */
function renderQuestion(
	template: string,
	vars: { key: string; name?: string; query?: string },
): FindNoulQuestion {
	let instructions = template;
	instructions = instructions.replaceAll('{{key}}', vars.key);
	if (vars.name !== undefined) {
		instructions = instructions.replaceAll('{{name}}', vars.name);
	}
	if (vars.query !== undefined) {
		instructions = instructions.replaceAll('{{query}}', vars.query);
	}
	return { type: 'noul', instructions };
}

/** 文件名判官请求（一个 tree 清单 + 每文件一个 noul） */
export function nameBatch(
	project: string,
	query: string,
	entries: ReadonlyArray<FindFileEntry & { index: number }>,
): FindJudgeRequest {
	const questions: Record<string, FindNoulQuestion> = {};
	entries.forEach((entry, i) => {
		const key = entryKey(i);
		const name = entry.rel.slice(entry.rel.lastIndexOf('/') + 1);
		questions[key] = renderQuestion(
			'Is the file tagged {{key}} ("{{name}}") likely to contain what this search is looking for: "{{query}}"? Judge by its name, size, and place in `tree`; apply `criteria.file`.',
			{ key, name, query },
		);
	});
	return {
		state: {
			criteria: { file: FILE_CRITERIA, folder: FOLDER_CRITERIA },
			format: TREE_FORMAT,
			project,
			search: query,
			task: TASK,
			tree: renderFindTree(entries, entryKey),
		},
		questions,
	};
}

/** 草图判官请求（多文件混合卡片） */
export function sketchBatch(query: string, cards: readonly FindSketchCard[]): FindJudgeRequest {
	const files: Record<string, string> = {};
	const passages: Record<string, [string, string]> = {};
	const questions: Record<string, FindNoulQuestion> = {};
	cards.forEach((card, k) => {
		const key = passageKey(k);
		files[card.fileKey] = card.rel;
		passages[key] = [card.fileKey, card.sketch];
		questions[key] = renderQuestion('Could passage {{key}} implement a requested step of search? Apply criteria.', {
			key,
		});
	});
	return {
		state: { criteria: SKETCH_CRITERIA, files: sorted(files), passages, search: query },
		questions,
	};
}

/** 完整片段验证请求（单文件内多条） */
export function passageBatch(
	query: string,
	rel: string,
	passages: readonly FindWindow[],
): FindJudgeRequest {
	const entries: Record<string, string> = {};
	const questions: Record<string, FindNoulQuestion> = {};
	passages.forEach((passage, k) => {
		const key = passageKey(k);
		entries[key] = plainContent(passage);
		questions[key] = renderQuestion(
			'Does `passages.{{key}}` substantively implement, define, or explain part of "{{query}}"? Apply `criteria`.',
			{ key, query },
		);
	});
	return {
		state: { criteria: PASSAGE_CRITERIA, file: rel, passages: entries, search: query },
		questions,
	};
}

