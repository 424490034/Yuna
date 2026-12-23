/** useExplorerSearchWiring — 侧栏搜索面板接线（激活缓冲替换 / 匹配行打开 / 多光标 / 替换后刷新） */

import { useCallback, useMemo, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import type { EditorTab } from '../../../../../agent-chat/src/components/editor/EditorTabBar';
import { MAIN_ROOT_KEY } from '../../../../../agent-chat/src/utils/workspaceFolders';
import type { OpenFileInTab } from './explorerWiringCore';

/** 搜索接线入参 */
export type UseExplorerSearchWiringParams = {
	/** 已打开标签池 */
	openTabs: EditorTab[];
	/** 活动标签 id */
	activeTabId: string | null;
	/** 读取单值编辑器缓冲（外部 store，避免根组件随打字重渲染） */
	getEditorValue: () => string;
	/** 写入单值编辑器缓冲 */
	setEditorValue: Dispatch<SetStateAction<string>>;
	/** 写入标签池 */
	setOpenTabs: Dispatch<SetStateAction<EditorTab[]>>;
	/** 按标签解析共享模型 */
	resolveGroupModel: (tabId: string) => MonacoEditorNS.ITextModel | null;
	/** 打开标签 */
	openFileInTab: OpenFileInTab;
	/** 跳转前写入导航历史 */
	pushCurrentPositionToNavHistory: () => void;
	/** 全局编辑器引用 */
	monacoEditorRef: RefObject<MonacoEditorNS.IStandaloneCodeEditor | null>;
	/** 资源管理器打开文件（含参考根前缀路由） */
	onExplorerOpenFile: (target: string) => void;
	/** 刷新 Git 状态 */
	refreshGit: () => void | Promise<unknown>;
};

/** 搜索接线返回值 */
export type ExplorerSearchWiringResult = {
	/** 激活编辑器缓冲替换 */
	replaceInActiveBuffer: (
		rootKey: string,
		rel: string,
		fn: (text: string) => { text: string; count: number },
	) => Promise<{ handled: boolean; count: number }>;
	/** 打开匹配行 */
	onOpenMatchAtLine: (
		rel: string,
		rootKey: string,
		line: number,
		selection?: { startColumn: number; endColumn: number },
	) => void;
	/** 搜索结果多光标 */
	onAddCursorsAtMatches: (
		rel: string,
		rootKey: string,
		matches: Array<{ line: number; startColumn: number; endColumn: number }>,
	) => Promise<void>;
	/** 全文替换成功后收尾 */
	onAfterContentReplace: () => void;
};

/** 侧栏搜索面板接线 */
export function useExplorerSearchWiring({
	openTabs,
	activeTabId,
	getEditorValue,
	setEditorValue,
	setOpenTabs,
	resolveGroupModel,
	openFileInTab,
	pushCurrentPositionToNavHistory,
	monacoEditorRef,
	onExplorerOpenFile,
	refreshGit,
}: UseExplorerSearchWiringParams): ExplorerSearchWiringResult {
	/** 激活编辑器缓冲替换（命中活动 tab 时改内存并标脏） */
	const replaceInActiveBuffer = useCallback(
		async (
			rootKey: string,
			rel: string,
			fn: (text: string) => { text: string; count: number },
		): Promise<{ handled: boolean; count: number }> => {
			const activeTab = openTabs.find((tab) => tab.id === activeTabId);
			if (!activeTab || activeTab.loadError === true) {
				return { handled: false, count: 0 };
			}
			const tabRel = activeTab.filePath.trim().replace(/\\/g, '/');
			const tabRoot = activeTab.rootKey ?? MAIN_ROOT_KEY;
			if (tabRel !== rel.trim().replace(/\\/g, '/') || tabRoot !== rootKey) {
				return { handled: false, count: 0 };
			}
			const sourceBuffer = resolveGroupModel(activeTab.id)?.getValue() ?? getEditorValue();
			const applied = fn(sourceBuffer);
			if (applied.count === 0) {
				return { handled: true, count: 0 };
			}
			setEditorValue(applied.text);
			const fp = activeTab.filePath.trim();
			const targetModel = resolveGroupModel(activeTab.id);
			if (targetModel) {
				targetModel.setValue(applied.text);
			}
			setOpenTabs((prev) =>
				prev.map((tab) =>
					tab.filePath === fp
						? targetModel
							? { ...tab, dirty: true }
							: { ...tab, dirty: true, draft: applied.text }
						: tab,
				),
			);
			return { handled: true, count: applied.count };
		},
		[openTabs, activeTabId, getEditorValue, setEditorValue, setOpenTabs, resolveGroupModel],
	);

	/** 搜索结果行打开（主项目直开，参考项目携带 rootKey） */
	const onOpenMatchAtLine = useCallback(
		(
			rel: string,
			rootKey: string,
			line: number,
			selection?: { startColumn: number; endColumn: number },
		) => {
			pushCurrentPositionToNavHistory();
			const locateOpts = selection
				? { revealColumn: selection.startColumn, revealEndColumn: selection.endColumn }
				: undefined;
			if (rootKey === MAIN_ROOT_KEY) {
				void openFileInTab(rel, line, undefined, locateOpts);
				return;
			}
			void openFileInTab(rel, line, undefined, { rootKey, ...(locateOpts ?? {}) });
		},
		[openFileInTab, pushCurrentPositionToNavHistory],
	);

	/** 搜索结果多光标（等待目标 model 就绪后设置选区） */
	const onAddCursorsAtMatches = useCallback(
		async (
			rel: string,
			rootKey: string,
			matches: Array<{ line: number; startColumn: number; endColumn: number }>,
		) => {
			if (matches.length === 0) {
				return;
			}
			const target = rootKey === MAIN_ROOT_KEY ? rel : `${rootKey}::${rel}`;
			void onExplorerOpenFile(target);
			const ed = monacoEditorRef.current;
			if (!ed) {
				return;
			}
			const relPath = rel.replace(/\\/g, '/');
			let model: MonacoEditorNS.ITextModel | null = null;
			for (let frames = 0; frames < 120; frames++) {
				const cur = ed.getModel();
				if (cur && cur.uri.path.replace(/\\/g, '/').endsWith(relPath)) {
					model = cur;
					break;
				}
				if (frames === 0 && cur && cur.uri.path.replace(/\\/g, '/').endsWith(relPath.split('/').pop() ?? '')) {
					model = cur;
					break;
				}
				await new Promise<void>((r) => {
					window.requestAnimationFrame(() => r());
				});
			}
			if (!model) {
				return;
			}
			try {
				const lineCount = model.getLineCount();
				const seen = new Set<string>();
				const selections = matches
					.map((m) => {
						const lineNumber = Math.max(1, Math.min(Math.floor(m.line), lineCount));
						const startColumn = Math.max(1, Math.min(Math.floor(m.startColumn), model.getLineMaxColumn(lineNumber)));
						const endColumn = Math.max(startColumn, Math.min(Math.floor(m.endColumn), model.getLineMaxColumn(lineNumber)));
						return { lineNumber, startColumn, endColumn };
					})
					.filter((s) => {
						const key = `${s.lineNumber}:${s.startColumn}:${s.endColumn}`;
						if (seen.has(key)) {
							return false;
						}
						seen.add(key);
						return true;
					})
					.sort((a, b) => a.lineNumber - b.lineNumber || a.startColumn - b.startColumn);
				if (selections.length === 0) {
					return;
				}
				const primary = selections[selections.length - 1]!;
				ed.setSelections(
					selections.map((s) => ({
						selectionStartLineNumber: s.lineNumber,
						selectionStartColumn: s.startColumn,
						endLineNumber: s.lineNumber,
						endColumn: s.endColumn,
						positionLineNumber: s.lineNumber,
						positionColumn: s.endColumn,
					})),
				);
				ed.revealRangeInCenterIfOutsideViewport({
					startLineNumber: primary.lineNumber,
					startColumn: primary.startColumn,
					endLineNumber: primary.lineNumber,
					endColumn: primary.endColumn,
				});
				ed.focus();
			} catch {
				/* 编辑器就绪态异常时静默放弃，不打断搜索流程 */
			}
		},
		[monacoEditorRef, onExplorerOpenFile],
	);

	/** 全文替换成功后收尾 */
	const onAfterContentReplace = useCallback(() => {
		void refreshGit();
	}, [refreshGit]);

	return useMemo(
		() => ({ replaceInActiveBuffer, onOpenMatchAtLine, onAddCursorsAtMatches, onAfterContentReplace }),
		[replaceInActiveBuffer, onOpenMatchAtLine, onAddCursorsAtMatches, onAfterContentReplace],
	);
}
