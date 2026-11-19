/**
 * 选择性提交草稿：保存单个代理树的预选改动，支持按路径增删选择并输出确切提交内容。
 */

import type { CallRecord } from './changeJournalCore';
import {
	buildContent,
	fromLines,
	type Attribution,
	type Classification,
} from './selectiveAttributionCore';
import { renderDraftShow, renderDraftSummary } from './selectiveDraftReportCore';
import { matchFiles, onlyInFiles, selectInFiles } from './selectiveDraftSelectionCore';
import type { FileState } from './selectivePatchCore';

/** 文件无行归属、需整体提交的原因 */
export type WholeReason = 'content' | 'symlink' | 'mode';

/** 一个改动路径的草稿状态 */
export interface FileChange {
	path: string;
	head: string | null;
	work: string | null;
	headMode: string | null;
	mode: string | null;
	whole?: WholeReason;
	attribution?: Attribution;
	classification?: Classification;
	selected: Set<number>;
	wholeSelected: boolean;
	editors: string[];
	hint?: CallRecord;
}

/** 提交内容：文本状态或工作区整体 */
export type SelectedChange =
	| { kind: 'text'; path: string; before: FileState | null; after: FileState | null }
	| {
			kind: 'whole';
			path: string;
			added: boolean;
			/** 符号链接等已知内容的整体提交；缺省按工作区 diff 取整体补丁 */
			before?: FileState | null;
			after?: FileState | null;
	  };

/** 选择目标：路径（精确/通配/唯一后缀）与可选 grep */
export interface SelectionTarget {
	path?: string;
	grep?: string;
}

/** 草稿初始化数据 */
export interface DraftInit {
	root: string;
	head: string | null;
	branch?: string;
	caller: string;
	scope: ReadonlySet<string>;
	agents: ReadonlyArray<{ id: string; parent?: string; inScope: boolean; running: boolean }>;
	files: FileChange[];
	staged: readonly string[];
	skipped: readonly string[];
}

/** 一个代理树的候选提交 */
export class Draft {
	readonly root: string;
	readonly head: string | null;
	readonly branch?: string;
	readonly caller: string;
	readonly scope: ReadonlySet<string>;
	readonly agents: DraftInit['agents'];
	readonly staged: readonly string[];
	readonly skipped: readonly string[];
	readonly files: readonly FileChange[];

	constructor(init: DraftInit) {
		this.root = init.root;
		this.head = init.head;
		this.branch = init.branch;
		this.caller = init.caller;
		this.scope = init.scope;
		this.agents = init.agents;
		this.staged = init.staged;
		this.skipped = init.skipped;
		this.files = init.files;
	}

	/** 草稿中的改动路径 */
	get paths(): string[] {
		return this.files.map((file) => file.path);
	}

	/** 每个有选中内容的路径要提交的确切内容 */
	selection(): SelectedChange[] {
		const changes: SelectedChange[] = [];
		for (const file of this.files) {
			if (!file.attribution) {
				if (!file.wholeSelected) {
					continue;
				}
				// info 符号链接以目标文本整体提交，避免 diff --no-index 跟随链接丢失 120000 模式
				if (file.whole === 'symlink') {
					changes.push({
						kind: 'whole',
						path: file.path,
						added: file.headMode === null,
						before:
							file.headMode === '120000' && file.head !== null
								? { text: file.head, mode: '120000' }
								: null,
						after: file.mode === '120000' && file.work !== null ? { text: file.work, mode: '120000' } : null,
					});
					continue;
				}
				changes.push({
					kind: 'whole',
					path: file.path,
					added: file.headMode === null,
					// info 模式变更等文本整体改动保留两侧快照，原生 diff 失败时可回退逐字补丁
					...(file.head !== null && file.work !== null && file.headMode !== null && file.mode !== null
						? {
								before: { text: file.head, mode: file.headMode },
								after: { text: file.work, mode: file.mode },
							}
						: {}),
				});
				continue;
			}
			if (file.selected.size === 0) {
				continue;
			}
			const content = fromLines(buildContent(file.attribution, file.selected));
			const mode = file.mode ?? file.headMode;
			const before =
				file.head === null || file.headMode === null ? null : { text: file.head, mode: file.headMode };
			const after = content === null || mode === null ? null : { text: content, mode };
			if (before?.text === after?.text && before?.mode === after?.mode) {
				continue;
			}
			changes.push({ kind: 'text', path: file.path, before, after });
		}
		return changes;
	}

	/** 选中目标改动，返回一行报告 */
	take(target: SelectionTarget): string {
		return selectInFiles(this.files, target, true);
	}

	/** 取消选中目标改动，返回一行报告 */
	drop(target: SelectionTarget): string {
		return selectInFiles(this.files, target, false);
	}

	/** 只保留匹配路径的改动，返回一行报告 */
	only(globs: readonly string[]): string {
		return onlyInFiles(this.files, globs);
	}

	/** 摘要：选中项、需复核项与保留项 */
	summary(): string {
		return renderDraftSummary(this);
	}

	/** 展示需要关注的文件（部分选中或需复核） */
	show(target?: string): string {
		return renderDraftShow(this, target);
	}

	/** 解析路径参数：精确、通配或唯一后缀 */
	match(target: string): FileChange[] {
		return matchFiles(this.files, target);
	}
}
