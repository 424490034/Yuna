import { useMemo, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { newSegmentId, type ComposerSegment } from '../utils/composerSegments';
import {
	getComposerCaretSnapshot,
	insertInlineChipReferenceAtCaret,
	readSegmentsFromRoot,
	type FileChipDomHandlers,
} from '../utils/composerRichDom';
import type { EditorTab } from '../components/editor/EditorTabBar';
import { readStoredWorkspaceLauncher } from '../components/shell/workspaceLaunchers';
import type { ShellLayoutMode } from '../components/shell/shellLayoutStorage';
import type { EditorInlineDiffState } from './useEditorTabs';
import { createExplorerMutations } from './useExplorerMutations';
import type { TFunction } from '../i18n';
import type { TurnTokenUsage } from '../types/ipcTypes';
import type { ParsedPlan } from '../utils/planParser';
import type { WorkspaceExplorerActions } from '../components/sidebar/explorerTypes';
import type { AgentConversationFileOpenOptions } from './useFileOperations';
import { MAIN_ROOT_KEY, type YunaFolder } from '../utils/workspaceFolders';

/** 动作集工厂依赖（主树与参考树共用；setter 引用稳定） */
export type WorkspaceExplorerActionDeps = {
	shell: NonNullable<Window['yunaShell']>;
	workspace: string | null;
	t: TFunction;
	/** 本树所属根键：缺省/主项目为 MAIN_ROOT_KEY；参考树传对应 rootKey */
	rootKey?: string;
	flashComposerAttachErr: (msg: string) => void;
	/** 成功态轻提示（导入完成等正向反馈；与错误提示同一条 toast 通道） */
	flashComposerInfo: (msg: string) => void;
	folders?: YunaFolder[];

	openFileInTab: (
		rel: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { background?: boolean } & AgentConversationFileOpenOptions
	) => Promise<void> | void;
	setOpenTabs: Dispatch<SetStateAction<EditorTab[]>>;
	activeTabId: string | null;
	setActiveTabId: (id: string | null) => void;
	filePath: string;
	setFilePath: (path: string) => void;
	setEditorValue: Dispatch<SetStateAction<string>>;
	setEditorInlineDiffByPath: Dispatch<SetStateAction<Record<string, EditorInlineDiffState>>>;

	appendEditorTerminal: (init?: { cwdRel?: string }) => Promise<void> | void;
	setEditorTerminalVisible: (visible: boolean) => void;
	setLayoutMode: Dispatch<SetStateAction<ShellLayoutMode>>;

	setComposerSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	composerRichBottomRef: RefObject<HTMLDivElement | null>;
	composerRichHeroRef: RefObject<HTMLDivElement | null>;

	refreshThreads: () => void | Promise<unknown>;
	loadMessages: (id: string) => Promise<unknown>;
	setCurrentId: Dispatch<SetStateAction<string | null>>;
	setLastTurnUsage: Dispatch<SetStateAction<TurnTokenUsage | null>>;
	setAwaitingReply: Dispatch<SetStateAction<boolean>>;
	setStreamingThreadId: Dispatch<SetStateAction<string | null>>;
	setStreaming: Dispatch<SetStateAction<string>>;
	setStreamingThinking: Dispatch<SetStateAction<string>>;
	clearStreamingToolPreviewNow: () => void;
	resetLiveAgentBlocks: () => void;
	streamStartedAtRef: { current: number | null };
	firstTokenAtRef: { current: number | null };
	setParsedPlan: Dispatch<SetStateAction<ParsedPlan | null>>;
	setPlanFilePath: Dispatch<SetStateAction<string | null>>;
	setPlanFileRelPath: Dispatch<SetStateAction<string | null>>;
	setInlineResendSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	setResendFromUserIndex: Dispatch<SetStateAction<number | null>>;

	refreshGit: () => void | Promise<unknown>;
};

/**
 * 资源管理器动作集工厂（纯函数）：主树与参考树共用同一构造，动作集完全一致。
 *
 * - rootKey 缺省为主项目；参考树传入对应 rootKey 后全部路径/终端/外部编辑器按该根解析
 * - 写操作（新建/重命名/粘贴/删除）由 createExplorerMutations 提供（含打开标签同步）
 * - 主树经 useWorkspaceExplorerActions（useMemo 包裹）复用；参考树直接调用工厂
 */
export function buildWorkspaceExplorerActions(deps: WorkspaceExplorerActionDeps): WorkspaceExplorerActions | null {
	const { shell, workspace, t, rootKey, flashComposerAttachErr, folders = [] } = deps;
	if (!shell || !workspace) {
		return null;
	}
	const effectiveRootKey = rootKey && rootKey !== MAIN_ROOT_KEY ? rootKey : MAIN_ROOT_KEY;
	const mutations = createExplorerMutations({
		shell,
		t,
		rootKey,
		folders,
		workspace,
		notifyError: flashComposerAttachErr,
		notifyInfo: deps.flashComposerInfo,
		setOpenTabs: deps.setOpenTabs,
		activeTabId: deps.activeTabId,
		setActiveTabId: deps.setActiveTabId,
		filePath: deps.filePath,
		setFilePath: deps.setFilePath,
		setEditorValue: deps.setEditorValue,
		setEditorInlineDiffByPath: deps.setEditorInlineDiffByPath,
		refreshGit: deps.refreshGit,
	});
	/** 相对路径 → 本根绝对路径（复制路径/外部编辑器用） */
	const joinAbs = (rel: string) => mutations.joinAbs(rel);
	const normPath = (p: string) => p.replace(/\\/g, '/');
	const focusComposer = () => {
		queueMicrotask(() => {
			if (deps.composerRichBottomRef.current) {
				deps.composerRichBottomRef.current.focus();
			} else {
				deps.composerRichHeroRef.current?.focus();
			}
		});
	};
	return {
		openToSide: (rel) => void deps.openFileInTab(rel, undefined, undefined, { background: true }),
		openInBrowser: async (rel) => {
			const r = (await shell.invoke('shell:openInBrowser', rel)) as { ok?: boolean; error?: string };
			if (!r?.ok) {
				flashComposerAttachErr(r?.error ?? t('explorer.errOpenBrowser'));
			}
		},
		openWithDefault: async (rel) => {
			const r = (await shell.invoke('shell:openDefault', rel)) as { ok?: boolean; error?: string };
			if (!r?.ok) {
				flashComposerAttachErr(r?.error ?? t('explorer.errOpenDefault'));
			}
		},
		revealInOs: async (rel) => {
			const r = (await shell.invoke('shell:revealInFolder', rel)) as { ok?: boolean; error?: string };
			if (!r?.ok) {
				flashComposerAttachErr(r?.error ?? t('explorer.errReveal'));
			}
		},
		openInTerminal: async (cwdRel) => {
			deps.setLayoutMode('editor');
			deps.setEditorTerminalVisible(true);
			// info 参考根：cwd 解析为该根下绝对路径（主进程对绝对路径直通）；主根走相对路径语义
			const refCwd = effectiveRootKey !== MAIN_ROOT_KEY ? joinAbs(cwdRel) : null;
			const effectiveCwd = refCwd ?? cwdRel;
			await deps.appendEditorTerminal(effectiveCwd !== '' ? { cwdRel: effectiveCwd } : undefined);
		},
		openInExternalEditor: async (rel) => {
			const r = (await shell.invoke('workspace:openInExternalTool', {
				tool: readStoredWorkspaceLauncher(),
				// info 绝对路径直通（主进程 resolveInRoot 拒绝相对外路径；绝对路径走直通分支）
				relPath: joinAbs(rel),
			})) as { ok?: boolean; error?: string };
			if (!r?.ok) {
				flashComposerAttachErr(r?.error ?? t('explorer.errOpenExternal'));
			}
		},
		copyAbsolutePath: async (rel) => {
			const r = (await shell.invoke('clipboard:writeText', joinAbs(rel))) as { ok?: boolean; error?: string };
			if (!r?.ok) {
				flashComposerAttachErr(r?.error ?? t('explorer.errClipboard'));
			}
		},
		copyRelativePath: async (rel) => {
			const r = (await shell.invoke('clipboard:writeText', normPath(rel))) as {
				ok?: boolean;
				error?: string;
			};
			if (!r?.ok) {
				flashComposerAttachErr(r?.error ?? t('explorer.errClipboard'));
			}
		},
		createEntry: mutations.createEntry,
		importEntries: mutations.importEntries,
		moveEntries: mutations.moveEntries,
		rename: mutations.rename,
		pasteEntries: mutations.pasteEntries,
		trashEntries: mutations.trashEntries,
		deletePermanentEntries: mutations.deletePermanentEntries,
		addToChat: (rel, isDir) => {
			// info 参考树引用需带 rootKey，主进程据此在对应参考根下解析路径；主项目缺省不写
			const refRootKey = effectiveRootKey !== MAIN_ROOT_KEY ? effectiveRootKey : undefined;
			// info 文件/目录段写入共享 composer 状态：agent 布局进中央/右侧输入栏，editor 布局进右侧模型对话
			// info 光标位置感知（记忆最后聚焦的输入框语义）：不能依赖 activeElement——
			// info 右键文件树后 composer 必然失焦，且左键点击菜单项还会清掉选区。
			// info 策略：优先当前选区（仍停留时），否则用聚焦期光标快照（markRichRootFocused/selectionchange 跟踪）；
			// info 聚焦过其他可输入元素（搜索框/另一个输入框）时快照已清除 → 回落追加末尾默认行为
			const candidateRoots = [deps.composerRichBottomRef.current, deps.composerRichHeroRef.current];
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
						deps.setComposerSegments(readSegmentsFromRoot(focusedRoot));
					},
				};
				insertInlineChipReferenceAtCaret(focusedRoot, rel, newSegmentId(), handlers, isDir, presetRange, refRootKey);
				return;
			}
			deps.setComposerSegments((prev) => {
				const next = [...prev];
				const last = next[next.length - 1];
				if (last?.kind === 'text' && last.text.length > 0 && !/\s$/.test(last.text)) {
					next[next.length - 1] = { ...last, text: `${last.text} ` };
				}
				next.push({ id: newSegmentId(), kind: 'file', path: rel, ...(isDir ? { isDirectory: true } : {}), ...(refRootKey ? { rootKey: refRootKey } : {}) });
				next.push({ id: newSegmentId(), kind: 'text', text: '' });
				return next;
			});
			focusComposer();
		},
		addToNewChat: async (rel, isDir) => {
			// info 参考树引用需带 rootKey，主进程据此在对应参考根下解析路径；主项目缺省不写
			const refRootKey = effectiveRootKey !== MAIN_ROOT_KEY ? effectiveRootKey : undefined;
			const r = (await shell.invoke('threads:create')) as { id: string };
			await deps.refreshThreads();
			await shell.invoke('threads:select', r.id);
			deps.setCurrentId(r.id);
			deps.setLastTurnUsage(null);
			deps.setAwaitingReply(false);
			deps.setStreamingThreadId(null);
			deps.setStreaming('');
			deps.setStreamingThinking('');
			deps.clearStreamingToolPreviewNow();
			deps.resetLiveAgentBlocks();
			deps.streamStartedAtRef.current = null;
			deps.firstTokenAtRef.current = null;
			deps.setParsedPlan(null);
			deps.setPlanFilePath(null);
			deps.setPlanFileRelPath(null);
			await deps.loadMessages(r.id);
			deps.setComposerSegments([
				{ id: newSegmentId(), kind: 'file', path: rel, ...(isDir ? { isDirectory: true } : {}), ...(refRootKey ? { rootKey: refRootKey } : {}) },
				{ id: newSegmentId(), kind: 'text', text: '' },
			]);
			deps.setInlineResendSegments([]);
			deps.setResendFromUserIndex(null);
			// info 不切布局：新线程在当前布局激活（editor 布局右侧对话标签栏同步新线程）
			focusComposer();
		},
	};
}

/** useWorkspaceExplorerActions 参数（与工厂依赖一致；workspace/shell 允许 null 供渐进挂载） */
export type UseWorkspaceExplorerActionsParams = Partial<WorkspaceExplorerActionDeps> & {
	shell: NonNullable<Window['yunaShell']> | undefined;
	workspace: string | null;
	t: TFunction;
	flashComposerAttachErr: (msg: string) => void;
};

/**
 * 主树右键动作集合 hook（useMemo 包裹纯工厂；依赖未就绪时返回 null）。
 * 参考树动作集由 EditorLeftSidebar 在参考项渲染处直接调用工厂构造（无需 hooks）。
 */
export function useWorkspaceExplorerActions(
	params: UseWorkspaceExplorerActionsParams
): WorkspaceExplorerActions | null {
	// info 调用方在 shell+workspace 就绪后必传全量字段；Partial 仅承载渐进挂载的空态
	const deps = params as WorkspaceExplorerActionDeps;
	return useMemo(
		() => (deps.shell && deps.workspace ? buildWorkspaceExplorerActions(deps) : null),
		[
			deps.shell,
			deps.workspace,
			deps.t,
			deps.rootKey,
			deps.folders,
			deps.flashComposerAttachErr,
			deps.flashComposerInfo,
			deps.openFileInTab,
			deps.setOpenTabs,
			deps.activeTabId,
			deps.setActiveTabId,
			deps.filePath,
			deps.setFilePath,
			deps.setEditorValue,
			deps.setEditorInlineDiffByPath,
			deps.appendEditorTerminal,
			deps.setEditorTerminalVisible,
			deps.setLayoutMode,
			deps.setComposerSegments,
			deps.composerRichBottomRef,
			deps.composerRichHeroRef,
			deps.refreshThreads,
			deps.loadMessages,
			deps.setCurrentId,
			deps.setLastTurnUsage,
			deps.setAwaitingReply,
			deps.setStreamingThreadId,
			deps.setStreaming,
			deps.setStreamingThinking,
			deps.clearStreamingToolPreviewNow,
			deps.resetLiveAgentBlocks,
			deps.setParsedPlan,
			deps.setPlanFilePath,
			deps.setPlanFileRelPath,
			deps.setInlineResendSegments,
			deps.setResendFromUserIndex,
			deps.refreshGit,
		]
	);
}
