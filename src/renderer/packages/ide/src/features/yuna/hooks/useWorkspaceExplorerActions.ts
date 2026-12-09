import { useMemo, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { newSegmentId, type ComposerSegment } from '../utils/composerSegments';
import { insertComposerFileReference } from '../utils/composerInsertion';
import type { EditorTab } from '../components/editor/EditorTabBar';
import { readStoredWorkspaceLauncher } from '../components/shell/workspaceLaunchers';
import type { ShellLayoutMode } from '../components/shell/shellLayoutStorage';
import type { EditorInlineDiffState } from './useEditorTabs';
import { createExplorerCompareAction } from './explorerCompareAction';
import { createExplorerMutations } from './useExplorerMutations';
import type { TFunction } from '../i18n';
import type { TurnTokenUsage } from '../types/ipcTypes';
import type { ParsedPlan } from '../utils/planParser';
import type { WorkspaceExplorerActions } from '../explorer/types';
import { applyCopyPathSeparator, type CopyPathSeparatorMode } from '../explorer/copyPathSeparator';
import type { ExplorerReadonlyGlobs } from '../explorer/explorerReadonly';
import type { ExplorerActionsWithDeleteDetails } from '../explorer/deleteDetails';
import type { AgentConversationFileOpenOptions } from './useFileOperations';
import { MAIN_ROOT_KEY, type YunaFolder } from '../utils/workspaceFolders';
import type { IncrementalNamingMode } from '../../../../../../../shared/ide/incrementalNaming';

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

	/** 重名增量命名策略（explorer.incrementalNaming：simple/smart/disabled；缺省 simple） */
	incrementalNaming?: IncrementalNamingMode;

	/** 复制绝对路径分隔符（explorer.copyPathSeparator；缺省 auto） */
	copyPathSeparator?: CopyPathSeparatorMode;

	/** 复制相对路径分隔符（explorer.copyRelativePathSeparator；缺省 auto） */
	copyRelativePathSeparator?: CopyPathSeparatorMode;

	/** 只读命中 glob（files.readonlyInclude；空/缺省不启用只读门禁） */
	readonlyInclude?: readonly string[];

	/** 只读豁免 glob（files.readonlyExclude） */
	readonlyExclude?: readonly string[];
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
	/** 只读 glob 门禁配置（include 为空表示不启用） */
	const readonlyGlobs: ExplorerReadonlyGlobs | undefined =
		deps.readonlyInclude && deps.readonlyInclude.length > 0
			? { include: deps.readonlyInclude, exclude: deps.readonlyExclude ?? [] }
			: undefined;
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
		incrementalNaming: deps.incrementalNaming,
		...(readonlyGlobs ? { readonlyGlobs } : {}),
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
	/** 基础动作集（公开签名） */
	const actions: WorkspaceExplorerActions = {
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
			// info 分隔符按设置换算（auto 跟随平台；强制值原样替换）
			const absPath = applyCopyPathSeparator(joinAbs(rel), deps.copyPathSeparator ?? 'auto');
			const r = (await shell.invoke('clipboard:writeText', absPath)) as { ok?: boolean; error?: string };
			if (!r?.ok) {
				flashComposerAttachErr(r?.error ?? t('explorer.errClipboard'));
			}
		},
		copyRelativePath: async (rel) => {
			// info 相对路径先归一再按设置换算分隔符（auto 在 Windows 下输出反斜杠）
			const relativePath = applyCopyPathSeparator(normPath(rel), deps.copyRelativePathSeparator ?? 'auto');
			const r = (await shell.invoke('clipboard:writeText', relativePath)) as {
				ok?: boolean;
				error?: string;
			};
			if (!r?.ok) {
				flashComposerAttachErr(r?.error ?? t('explorer.errClipboard'));
			}
		},
		// 比较两文件（A=暂存基线左侧 original，B=当前文件右侧 modified）：走内联 DiffEditor 只读对比通道
		compareFiles: createExplorerCompareAction({
			shell,
			setEditorInlineDiffByPath: deps.setEditorInlineDiffByPath,
			openFileInTab: deps.openFileInTab,
		}),
		createEntry: mutations.createEntry,
		importEntries: mutations.importEntries,
		moveEntries: mutations.moveEntries,
		rename: mutations.rename,
		pasteEntries: mutations.pasteEntries,
		trashEntries: mutations.trashEntries,
		deletePermanentEntries: mutations.deletePermanentEntries,
		addToChat: (rel, isDir, label) => {
			// info 参考树引用需带 rootKey，主进程据此在对应参考根下解析路径；主项目缺省不写
			const refRootKey = effectiveRootKey !== MAIN_ROOT_KEY ? effectiveRootKey : undefined;
			// info 文件/目录段写入共享 composer 状态：agent 布局进中央/右侧输入栏，editor 布局进右侧模型对话
			// info 插入位置语义与编辑器选区「添加到对话」共用共享实现（光标感知，无光标时回落末尾）
			const insertedAtCaret = insertComposerFileReference(
				{
					composerRichBottomRef: deps.composerRichBottomRef,
					composerRichHeroRef: deps.composerRichHeroRef,
					setComposerSegments: deps.setComposerSegments,
				},
				rel,
				{ isDirectory: isDir, ...(refRootKey ? { rootKey: refRootKey } : {}), ...(label ? { label } : {}) },
			);
			if (!insertedAtCaret) {
				focusComposer();
			}
		},
		addToNewChat: async (rel, isDir, label) => {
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
				{ id: newSegmentId(), kind: 'file', path: rel, ...(isDir ? { isDirectory: true } : {}), ...(refRootKey ? { rootKey: refRootKey } : {}), ...(label ? { label } : {}) },
				{ id: newSegmentId(), kind: 'text', text: '' },
			]);
			deps.setInlineResendSegments([]);
			deps.setResendFromUserIndex(null);
			// info 不切布局：新线程在当前布局激活（editor 布局右侧对话标签栏同步新线程）
			focusComposer();
		},
	};
	// info 追加逐项删除结果能力（公开签名保持布尔兼容，删除流程按可选字段探测）
	const withDeleteDetails: ExplorerActionsWithDeleteDetails = {
		...actions,
		trashEntriesDetailed: mutations.trashEntriesDetailed,
		deletePermanentDetailed: mutations.deletePermanentDetailed,
	};
	return withDeleteDetails;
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
		// eslint-disable-next-line react-hooks/exhaustive-deps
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
			deps.incrementalNaming,
			deps.copyPathSeparator,
			deps.copyRelativePathSeparator,
			deps.readonlyInclude,
			deps.readonlyExclude,
		]
	);
}
