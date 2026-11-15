/**
 * 行级暂存 hook：为 SCM 多文件差异视图提供 HEAD 原稿读取、块/选区级暂存、
 * 整文件取消暂存与还原，以及操作后的刷新链路。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { parseDiffHunks, buildLineChanges, hunkSelection, selectedLinesSelection, rebuildModifiedContent, type ParsedDiffHunk, type ParsedDiffLine } from './diffHunks';

type Shell = NonNullable<Window['yunaShell']>;

/** hook 入参 */
export interface UseScmLineStageOptions {
	/** 渲染进程 shell 桥 */
	shell: Shell | undefined;
	/** 目标仓库根键 */
	rootKey: string;
	/** 当前文件相对路径（空串表示未选中） */
	rel: string;
	/** 当前文件 diff 文本（空串表示无 diff） */
	diff: string;
	/** 写操作完成后的外部刷新回调（重拉 diff + 状态） */
	onMutated: () => void;
}

/** hook 返回值 */
export interface ScmLineStageApi {
	/** HEAD 原稿全文（未加载时为 null） */
	originalContent: string | null;
	/** 解析后的 hunk 集合（依赖 diff 与原稿就绪） */
	hunks: readonly ParsedDiffHunk[];
	/** 某操作进行中（供按钮 loading/禁用） */
	busy: boolean;
	/** 最近一次操作错误（空串表示无错误） */
	error: string;
	/** 暂存整个 hunk */
	stageHunk: (hunk: ParsedDiffHunk) => Promise<void>;
	/** 暂存所选行集合 */
	stageLines: (lines: readonly ParsedDiffLine[]) => Promise<void>;
	/** 整文件取消暂存 */
	unstageFile: () => Promise<void>;
	/** 整文件还原（调用方负责确认交互） */
	revertFile: () => Promise<void>;
}

/**
 * SCM 行级暂存 hook。
 * @param options 入参对象
 * @returns 行级暂存能力 API
 */
export function useScmLineStage(options: UseScmLineStageOptions): ScmLineStageApi {
	const { shell, rootKey, rel, diff, onMutated } = options;
	// HEAD 原稿全文
	const [originalContent, setOriginalContent] = useState<string | null>(null);
	// 操作互斥/按钮 loading
	const [busy, setBusy] = useState(false);
	// 最近错误
	const [error, setError] = useState('');
	// 已加载原稿的 rel（rel 变化时避免旧稿误用）
	const loadedRelRef = useRef<string>('');

	// info rel 变化时复位原稿与错误，拉取 HEAD 内容
	useEffect(() => {
		setOriginalContent(null);
		setError('');
		loadedRelRef.current = '';
		if (!shell || !rel || !diff) {
			return;
		}
		let disposed = false;
		void (async () => {
			try {
				const r = (await shell.invoke('git:showFile', 'HEAD', rel, rootKey)) as {
					ok?: boolean;
					content?: string;
				};
				if (disposed) {
					return;
				}
				if (r?.ok && typeof r.content === 'string') {
					setOriginalContent(r.content);
					loadedRelRef.current = rel;
				} else {
					// 新增文件：HEAD 无此文件，原稿按空串处理（同样允许块级暂存）
					setOriginalContent('');
					loadedRelRef.current = rel;
				}
			} catch {
				if (!disposed) {
					setError('load-original-failed');
				}
			}
		})();
		return () => {
			disposed = true;
		};
	}, [shell, rootKey, rel, diff]);

	// info diff 就绪后解析 hunk 集合（纯内存计算，随 diff 变化重算）
	const hunks = originalContent !== null && loadedRelRef.current === rel ? parseDiffHunks(diff).hunks : [];

	/** 通用写执行收口：互斥门 + 调用 + 刷新 + 错误处理 */
	const runWrite = useCallback(
		async (action: () => Promise<void>) => {
			if (!shell || busy) {
				return;
			}
			setBusy(true);
			setError('');
			try {
				await action();
				onMutated();
			} catch (e) {
				setError(e instanceof Error ? e.message : String(e));
			} finally {
				setBusy(false);
			}
		},
		[shell, busy, onMutated],
	);

	/** 暂存整个 hunk */
	const stageHunk = useCallback(
		(hunk: ParsedDiffHunk) =>
			runWrite(async () => {
			const selection = hunkSelection(hunk);
			if (originalContent === null) {
				throw new Error('original-not-ready');
			}
			if (!selection) {
				return;
			}
				const parsed = { hunks: [hunk] };
				await shell!.invoke('git:stageRange', {
					rel,
					originalContent,
					modifiedContent: rebuildModifiedContent(originalContent ?? '', { hunks: [hunk] }),
					changes: buildLineChanges(parsed.hunks),
					selection,
				}, rootKey);
			}),
		[runWrite, originalContent, rel, rootKey, shell],
	);

	/** 暂存所选行 */
	const stageLines = useCallback(
		(lines: readonly ParsedDiffLine[]) =>
			runWrite(async () => {
				const selection = selectedLinesSelection(lines);
				if (originalContent === null) {
					throw new Error('original-not-ready');
				}
				if (!selection) {
					return;
				}
				// 所选行可能跨 hunk：把全部 hunk 作为 changes 传入，selection 命中过滤交给后端
				const all = parseDiffHunks(diff);
				await shell!.invoke('git:stageRange', {
					rel,
					originalContent,
					modifiedContent: rebuildModifiedContent(originalContent, all),
					changes: buildLineChanges(all.hunks),
					selection,
				}, rootKey);
			}),
		[runWrite, originalContent, diff, rel, rootKey, shell],
	);

	/** 整文件取消暂存 */
	const unstageFile = useCallback(
		() =>
			runWrite(async () => {
				await shell!.invoke('git:unstage', rel, rootKey);
			}),
		[runWrite, rel, rootKey, shell],
	);

	/** 整文件还原 */
	const revertFile = useCallback(
		() =>
			runWrite(async () => {
				await shell!.invoke('git:clean', rel, undefined, rootKey);
			}),
		[runWrite, rel, rootKey, shell],
	);

	return { originalContent, hunks, busy, error, stageHunk, stageLines, unstageFile, revertFile };
}
