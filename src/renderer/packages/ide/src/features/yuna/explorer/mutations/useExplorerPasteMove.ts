/**
 * useExplorerPasteMove — 资源管理器复制/剪切粘贴与仓内拖拽移动（增量命名、撤销接线）。
 */

import { resolveIncrementalName } from '../../../../../../../../shared/ide/incrementalNaming';
import type { ExplorerClipboardItem, ExplorerPasteResult } from '../types';
import type { ExplorerMutationContext, ExplorerRemapPair } from './explorerMutationContext';
import { childRelOf, normPath } from './explorerMutationShared';

/** 粘贴/移动写操作 */
export type ExplorerPasteMoveMutations = {
	/** 粘贴剪贴板条目：返回明细结果（ok/moved/copied/failed） */
	pasteEntries: (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>
	) => Promise<ExplorerPasteResult>;
	/** 仓内拖拽移动条目到目标目录：剪切粘贴语义 */
	moveEntries: (destDirRel: string, items: ExplorerClipboardItem[]) => Promise<boolean>;
};

/**
 * 创建粘贴/移动写操作。
 * @param ctx 共享上下文
 */
export function createExplorerPasteMove(ctx: ExplorerMutationContext): ExplorerPasteMoveMutations {
	const { shell, rootOptions, writeOptions, incrementalNaming, isReadonlyRel, applyRemap, undoRecorder, refreshGit } =
		ctx;

	/** 重名增量命名（按设置策略；disabled 时返回 null 由调用方报冲突） */
	const nextAvailableName = (name: string, taken: ReadonlySet<string>): string | null =>
		resolveIncrementalName(name, taken, incrementalNaming);

	/**
	 * 粘贴剪贴板条目（copy 复制 / cut 移动；重名时自动增量命名重试）。
	 * 单条失败即停止后续条目，但已完成部分照常同步标签并记录一条撤销（逆动作仅覆盖已完成条目）。
	 */
	const pasteEntries = async (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>
	): Promise<ExplorerPasteResult> => {
		// info 只读门禁：目标目录命中只读规则时拒绝粘贴
		if (isReadonlyRel(destDirRel, true)) {
			return { ok: false, moved: [], copied: [], failed: items.map((item) => item.rel), errorCode: 'path-readonly' };
		}
		// info 剪切会移除源条目：源侧只读必须拦截；复制只读取源内容，允许放行
		if (mode === 'cut' && items.some((item) => isReadonlyRel(item.rel, item.isDir))) {
			return { ok: false, moved: [], copied: [], failed: items.map((item) => item.rel), errorCode: 'source-readonly' };
		}
		// info 目标目录已有条目名集合（重名增量命名基准）
		const destList = (await shell.invoke('fs:listDir', destDirRel, rootOptions)) as {
			ok?: boolean;
			entries?: Array<{ name: string }>;
		};
		const taken = new Set((destList?.entries ?? []).map((e) => e.name));
		const movedPairs: ExplorerRemapPair[] = [];
		const copiedPairs: ExplorerRemapPair[] = [];
		/** 未完成的源相对路径（单条失败 + 其后未处理条目） */
		const failed: string[] = [];
		/** 首个失败原因（调用方统一映射文案） */
		let errorCode: string | undefined;
		/** 批量结果：冲突或单条失败即停止，但已完成的剪切条目仍同步标签 */
		let ok = true;
		for (let index = 0; index < items.length; index++) {
			const item = items[index];
			const base = normPath(item.rel).split('/').pop() ?? item.rel;
			let nextName = nameOverrides[item.rel] ?? base;
			const channel = mode === 'copy' ? 'fs:copyEntry' : 'fs:moveEntry';
			let r = (await shell.invoke(channel, item.rel, destDirRel, nextName, writeOptions)) as {
				ok?: boolean;
				rel?: string;
				error?: string;
			};
			if (!r?.ok && r?.error === 'destination exists') {
				const resolved = nextAvailableName(nextName, taken);
				if (resolved == null) {
					errorCode = 'name-conflict';
					ok = false;
				} else {
					nextName = resolved;
					r = (await shell.invoke(channel, item.rel, destDirRel, nextName, writeOptions)) as {
						ok?: boolean;
						rel?: string;
						error?: string;
					};
				}
			}
			if (ok && !r?.ok) {
				errorCode = r?.error ?? 'unknown';
				ok = false;
			}
			if (!ok) {
				// 失败条目与其后未处理条目一并记为未完成，供调用方重试或提示
				for (let rest = index; rest < items.length; rest++) {
					failed.push(items[rest].rel);
				}
				break;
			}
			taken.add(nextName);
			/** 本次条目落点相对路径 */
			const landedRel = r.rel ?? childRelOf(destDirRel, nextName);
			if (mode === 'cut') {
				movedPairs.push({ rel: item.rel, newRel: landedRel, isDir: item.isDir });
			} else {
				copiedPairs.push({ rel: item.rel, newRel: landedRel, isDir: item.isDir });
			}
		}
		if (movedPairs.length > 0) {
			applyRemap(movedPairs);
		}
		// info 已完成部分单独记录一条撤销：部分失败时可回滚已移动/已复制的条目（逆动作只含已完成项）
		if (mode === 'cut' && movedPairs.length > 0) {
			undoRecorder.recordMove(movedPairs);
		}
		if (mode === 'copy' && copiedPairs.length > 0) {
			undoRecorder.recordCopy(copiedPairs);
		}
		await refreshGit();
		return {
			ok,
			moved: movedPairs.map((pair) => pair.newRel),
			copied: copiedPairs.map((pair) => pair.newRel),
			failed,
			...(errorCode ? { errorCode } : {}),
		};
	};

	/** 仓内拖拽移动：复用剪切粘贴链路（重名增量命名、打开标签重映射、git 刷新语义完全一致） */
	const moveEntries = async (
		destDirRel: string,
		items: ExplorerClipboardItem[]
	): Promise<boolean> => {
		/** 粘贴明细结果（失败提示由调用方按结构化结果统一处理） */
		return (await pasteEntries(destDirRel, 'cut', items, {})).ok;
	};

	return { pasteEntries, moveEntries };
}
