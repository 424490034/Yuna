/**
 * composerInsertion：向富文本输入框插入文件引用的共享实现。
 * 「资源管理器右键添加到对话」与「编辑器选区添加到对话」共用同一份光标感知逻辑，
 * 保证两处插入位置语义完全一致。
 */

import type { Dispatch, RefObject, SetStateAction } from 'react';
import { newSegmentId, type ComposerLineRange, type ComposerSegment } from './composerSegments';
import {
	getComposerCaretSnapshot,
	insertInlineChipReferenceAtCaret,
	readSegmentsFromRoot,
	type FileChipDomHandlers,
} from './composerRichDom';

/** 插入目标：hero/bottom 两个富文本输入框引用 + 共享 segments 状态写入器 */
export type ComposerInsertionTargets = {
	/** 底部（stacked）输入框引用 */
	composerRichBottomRef: RefObject<HTMLDivElement | null>;
	/** 中央（hero）输入框引用 */
	composerRichHeroRef: RefObject<HTMLDivElement | null>;
	/** 共享 composer segments 状态写入器 */
	setComposerSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
};

/** 插入选项：目录引用 / 行范围快照 / 归属根键 */
export type ComposerFileReferenceOptions = {
	/** 目录引用（文件夹添加到对话） */
	isDirectory?: boolean;
	/** 编辑器选区行范围（1-based 闭区间）；缺省为整文件引用 */
	lineRange?: ComposerLineRange;
	/** 归属工作区根键：缺省/main 为主项目，其他值为参考项目根键 */
	rootKey?: string;
	/** chip 展示文案覆盖（终端快照等自定义标签）；缺省展示文件名 */
	label?: string;
};

/**
 * 插入文件/目录引用到富文本输入框，返回是否走了光标感知路径。
 *
 * 光标位置感知（记忆最后聚焦的输入框语义）：不能依赖 activeElement——
 * 右键文件树 / 点击编辑器浮层后 composer 必然失焦，且左键点击菜单项还会清掉选区。
 * 策略：优先当前选区（仍停留时），否则用聚焦期光标快照（markRichRootFocused/selectionchange 跟踪）；
 * 聚焦过其他可输入元素（搜索框/另一个输入框）时快照已清除 → 回落追加末尾默认行为。
 */
export function insertComposerFileReference(
	targets: ComposerInsertionTargets,
	relPath: string,
	options?: ComposerFileReferenceOptions,
): boolean {
	const { composerRichBottomRef, composerRichHeroRef, setComposerSegments } = targets;
	const isDirectory = options?.isDirectory === true;
	const lineRange = options?.lineRange;
	const rootKey = options?.rootKey;
	const label = options?.label;
	const candidateRoots = [composerRichBottomRef.current, composerRichHeroRef.current];
	const focusedRoot = candidateRoots.find(
		(root): root is HTMLDivElement =>
			!!root && (document.activeElement === root || getComposerCaretSnapshot(root) !== null),
	);
	if (focusedRoot) {
		const presetRange = getComposerCaretSnapshot(focusedRoot);
		const handlers: FileChipDomHandlers = {
			onPreview: () => {
				/* chip 点击预览由 ComposerRichInput 自身事件接管，此处无需处理 */
			},
			// info DOM 变更后回读 segments 同步共享状态（单一数据源仍是 composer segments state）
			onStructureChange: () => {
				setComposerSegments(readSegmentsFromRoot(focusedRoot));
			},
		};
		insertInlineChipReferenceAtCaret(
			focusedRoot,
			relPath,
			newSegmentId(),
			handlers,
			isDirectory,
			presetRange,
			rootKey,
			lineRange,
			label,
		);
		return true;
	}
	setComposerSegments((prev) => {
		const next = [...prev];
		const last = next[next.length - 1];
		if (last?.kind === 'text' && last.text.length > 0 && !/\s$/.test(last.text)) {
			next[next.length - 1] = { ...last, text: `${last.text} ` };
		}
		next.push({
			id: newSegmentId(),
			kind: 'file',
			path: relPath,
			...(isDirectory ? { isDirectory: true } : {}),
			...(lineRange ? { startLine: lineRange.startLine, endLine: lineRange.endLine } : {}),
			...(rootKey ? { rootKey } : {}),
			...(label ? { label } : {}),
		});
		next.push({ id: newSegmentId(), kind: 'text', text: '' });
		return next;
	});
	return false;
}
