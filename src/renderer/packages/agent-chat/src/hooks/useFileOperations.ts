import { useCallback, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { Modal, message } from 'antd';
import { tabIdFromPath, type EditorTab } from '../components/editor/EditorTabBar';
import { initialMarkdownViewForTab } from '../utils/editorMarkdownView';
import { deriveOriginalContentFromUnifiedDiff } from '../utils/editorInlineDiff';
import { normalizeWorkspaceRelPath } from '../utils/agentFileChangesFromGit';
import { WORKSPACE_BINDING_BLOCKED_EVENT } from './useWorkspaceManager';
import { voidShellDebugLog } from '../utils/tabCloseDebug';
import {
	getEditorDiskBaseline,
	setEditorDiskBaseline,
} from '../utils/editorDiskBaseline';
import {
	clearEditorDiskMeta,
	editorDiskMetaKey,
	getEditorDiskMeta,
	isDiskUnchangedSince,
	setEditorDiskMeta,
	type EditorDiskMeta,
	type EditorLineEnding,
} from '../utils/editorDiskMeta';
import { getYunaRootPopupContainer } from '../utils/yunaPopupContainer';
import { workspaceRelativeFileUrl } from '../utils/workspaceUri';
import {
	displayNameFor,
	EXTERNAL_ROOT_KEY,
	externalFileIdFor,
	fileIdFor,
	GIT_ERROR_ROOT_KEY,
	MAIN_ROOT_KEY,
	type YunaFolder,
} from '../utils/workspaceFolders';
import type { TFunction } from '../i18n';
import {
	type EditorInlineDiffState,
	type EditorPtySession,
} from './useEditorTabs';
import { computeReplacedPreview, resolveOpenTargetGroupId, type EditorGroupsCoreApi } from './useEditorGroups';
import type { ShellLayoutMode } from '../components/shell/shellLayoutStorage';
import {
	createShellIntegrationNonce,
	registerShellIntegrationNonce,
} from '../components/editor/pty/shellIntegrationNonceRegistry';
import { loadTerminalSettings } from '../components/editor/terminalShared/terminalSettings';
import { normalizePendingReveal } from '../utils/pendingReveal';
import { isMediaPreviewActive, isMediaPreviewPath } from '../utils/mediaPreview';
import { saveFileCore } from '../explorer/utils/saveFileCore';
// info 扩展宿主文档保存桥：写盘前触发 onWillSave 参与链、写盘成功后广播官方 didSave（扩展事件数据源）
import { notifyIdeDocumentSaved, runIdeWillSaveParticipants } from '../extensions/extDocumentSaveBridge';

/** 工作区守卫错误码 → 可读提示（非守卫错误返回 undefined） */
function workspaceGuardErrorMessage(code: string | undefined, t: TFunction): string | undefined {
	switch (code) {
		case 'workspace-in-user-data':
			return t('ws.errInUserData');
		case 'workspace-contains-user-data':
			return t('ws.errContainsUserData');
		case 'workspace-in-install-dir':
			return t('ws.errInInstallDir');
		case 'workspace-contains-install-dir':
			return t('ws.errContainsInstallDir');
		default:
			return undefined;
	}
}

/** 读盘响应（fs:readFile）中与对账/写回相关的字段 */
type ReadFileDiskFields = {
	ok: boolean;
	content?: string;
	error?: string;
	encoding?: string;
	lineEndings?: string;
	size?: number;
	mtimeMs?: number;
};

/** 写盘响应（fs:writeFile）中与对账相关的字段 */
type WriteFileResponse = {
	ok?: boolean;
	error?: string;
	encoding?: string;
	lineEndings?: string;
	size?: number;
	mtimeMs?: number;
};

/** 由读盘响应构造磁盘元信息（缺省字段回落保守值，避免误判磁盘未变） */
function diskMetaFromRead(read: ReadFileDiskFields): EditorDiskMeta {
	return {
		encoding: read.encoding ?? 'utf8',
		lineEndings: (read.lineEndings ?? 'none') as EditorLineEnding,
		size: typeof read.size === 'number' ? read.size : 0,
		mtimeMs: typeof read.mtimeMs === 'number' ? read.mtimeMs : 0,
	};
}

export type AgentConversationFileOpenOptions = {
	diff?: string | null;
	allowReviewActions?: boolean;
	/** 文件归属根键（缺省主项目；参考项目/工作区外文件由调用方按绝对路径解析后给出） */
	rootKey?: string;
	/** 强制固定打开（绕过预览态：资源管理器双击转正语义） */
	forcePinned?: boolean;
};

/** 关闭 dirty 标签确认弹窗状态（pendingCloseTabId 定位目标，closeDirtyConfirmOpen 控制显隐） */
export type CloseDirtyConfirmState = {
	/** 待确认关闭的 tab id */
	pendingCloseTabId: string | null;
	/** 确认弹窗是否可见 */
	closeDirtyConfirmOpen: boolean;
	/** 目标文件展示名（弹窗文案用） */
	closeDirtyFileName: string;
	/** 确认后是否先保存再关闭 */
	closeDirtySaveFirst: boolean;
};

export type UseFileOperationsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	t: TFunction;
	workspace: string | null;
	/** 多根 folder 列表（参考项目 tab 消歧与 rootKey 解析用） */
	folders: YunaFolder[];
	layoutMode: ShellLayoutMode;
	setLayoutMode: (mode: ShellLayoutMode) => void;
	/** editor 布局分流（打开文件夹/最近文件夹新开独立窗口：跨项目开新窗/聚焦持有窗口） */
	isEditorLayout: boolean;
	currentId: string | null;
	refreshGit: () => void | Promise<unknown>;
	refreshThreads: () => void | Promise<unknown>;
	clearWorkspaceConversationState: () => void;
	setWorkspace: Dispatch<SetStateAction<string | null>>;
	setWorkspacePickerOpen: (open: boolean) => void;
	applyWorkspacePath: (path: string) => Promise<void>;

	openTabs: EditorTab[];
	setOpenTabs: Dispatch<SetStateAction<EditorTab[]>>;
	activeTabId: string | null;
	setActiveTabId: (id: string | null) => void;
	filePath: string;
	setFilePath: (path: string) => void;
	editorValue: string;
	setEditorValue: Dispatch<SetStateAction<string>>;
	setEditorInlineDiffByPath: Dispatch<SetStateAction<Record<string, EditorInlineDiffState>>>;
	setSaveToastKey: Dispatch<SetStateAction<number>>;
	setSaveToastVisible: (visible: boolean) => void;
	editorLoadRequestRef: MutableRefObject<number>;
	pendingEditorHighlightRangeRef: MutableRefObject<{
		start: number;
		end: number;
		startColumn?: number;
		endColumn?: number;
	} | null>;
	/** 请求一次编辑器定位（目标内容落模型后由 openFileInTab 触发） */
	bumpReveal?: () => void;
	editorTerminalCreateLockRef: MutableRefObject<boolean>;
	/** 待登记的 shell integration nonce（会话创建期间暂存，成功后按会话 id 登记） */
	pendingShellIntegrationNonceRef: MutableRefObject<string | null>;
	/** editor 终端工作区代次（切换/关闭时递增，丢弃过期创建结果） */
	editorTerminalWorkspaceEpochRef?: MutableRefObject<number>;
	/** 当前 editor 终端会话列表的同步快照（关闭面板时在状态外终止会话） */
	editorTerminalSessionsRef?: MutableRefObject<EditorPtySession[]>;
	setEditorTerminalSessions: Dispatch<SetStateAction<EditorPtySession[]>>;
	setActiveEditorTerminalId: (id: string | null) => void;
	setEditorTerminalVisible: (visible: boolean) => void;
	/** 与桌面「终端」菜单联动：新建终端时关闭下拉 */
	setTerminalMenuOpen: (open: boolean) => void;
	/** 编辑器组服务（可选：提供时关闭链路为组感知，缺省退化旧单组逻辑） */
	editorGroups?: EditorGroupsCoreApi;
	/** 组面板共享模型解析（tabId → monaco 模型）：保存/关闭/切页的内容真相源读取，缺省走单值缓冲 */
	resolveGroupModel?: (tabId: string) => { getValue: () => string; setValue: (text: string) => void } | null;
	/** tab 内容成功落盘后的登记回调（分组布局记录保存版本号，撤销回存点自动清脏） */
	onTabSaved?: (tabId: string) => void;
	/** 外部内容写回共享模型（磁盘刷新/还原语义）：force 时覆盖未保存修改并重置保存基线 */
	writeGroupModel?: (
		relPath: string,
		rootKey: string | undefined,
		content: string,
		opts?: { force?: boolean }
	) => void;
	/** tab 终关资源释放：清内容缓存与保存基线、延迟销毁共享模型（全部组关闭后调用） */
	onTabClosed?: (tabId: string) => void;
	/** 只读 glob 配置（files.readonlyInclude / files.readonlyExclude；随保存请求下发主进程门禁） */
	readonlyGlobs?: { include: string[]; exclude: string[] };
	/** 预览态开关（workbench.editor.enablePreview，默认 true；缺省视为关闭以保旧语义） */
	enablePreview?: boolean;
	/** 组叶视觉顺序（锁定组打开回落按此序取第一个未锁定组；缺省用组数组序） */
	openGroupLeafOrder?: () => string[];
};

export function useFileOperations(p: UseFileOperationsParams) {
	const {
		shell,
		t,
		workspace,
		folders,
		layoutMode,
		setLayoutMode,
		isEditorLayout,
		currentId,
		refreshGit,
		refreshThreads,
		clearWorkspaceConversationState,
		setWorkspace,
		setWorkspacePickerOpen,
		applyWorkspacePath,
		openTabs,
		setOpenTabs,
		activeTabId,
		setActiveTabId,
		filePath,
		setFilePath,
		editorValue,
		setEditorValue,
		setEditorInlineDiffByPath,
		setSaveToastKey,
		setSaveToastVisible,
		editorLoadRequestRef,
		pendingEditorHighlightRangeRef,
		bumpReveal,
		editorTerminalCreateLockRef,
		pendingShellIntegrationNonceRef,
		editorTerminalWorkspaceEpochRef,
		editorTerminalSessionsRef,
		setEditorTerminalSessions,
		setActiveEditorTerminalId,
		setEditorTerminalVisible,
		setTerminalMenuOpen,
		editorGroups,
		resolveGroupModel,
		onTabSaved,
		writeGroupModel,
		onTabClosed,
		readonlyGlobs,
		enablePreview = false,
		openGroupLeafOrder,
	} = p;

	const setEditorInlineDiffState = useCallback(
		(relPath: string, state: EditorInlineDiffState | null) => {
			const normalizedRel = normalizeWorkspaceRelPath(relPath);
			setEditorInlineDiffByPath((prev) => {
				if (!state) {
					if (!(normalizedRel in prev)) {
						return prev;
					}
					const next = { ...prev };
					delete next[normalizedRel];
					return next;
				}
				return {
					...prev,
					[normalizedRel]: {
						...state,
						filePath: normalizedRel,
					},
				};
			});
		},
		[setEditorInlineDiffByPath]
	);

	// 同步 tab 加载失败标记：加载失败的占位内容禁止经「保存并关闭」落盘（rootKey 缺省视为主项目；
	// 外部文件走 ext 标识，与打开链路同一键空间，否则标记落在不存在的 tab 上而失联）
	const markTabLoadError = useCallback(
		(relPath: string, hasError: boolean, rootKey?: string) => {
			const tid =
				rootKey === EXTERNAL_ROOT_KEY ? externalFileIdFor(relPath) : fileIdFor(rootKey ?? MAIN_ROOT_KEY, relPath);
			setOpenTabs((prev) => {
				if (!prev.some((tab) => tab.id === tid)) {
					return prev;
				}
				return prev.map((tab) => (tab.id === tid ? { ...tab, loadError: hasError || undefined } : tab));
			});
		},
		[setOpenTabs]
	);

	/** 关闭确认弹窗状态：无 pending 即隐藏（pendingCloseGroupId 记录关闭发起组，确认后仅从该组移除） */
	const [closeDirtyConfirm, setCloseDirtyConfirm] = useState<{
		pendingCloseTabId: string | null;
		pendingCloseGroupId: string | null;
		closeDirtyFileName: string;
	}>({ pendingCloseTabId: null, pendingCloseGroupId: null, closeDirtyFileName: '' });
	// 保存请求进行中标志：Ctrl+S / 保存按钮 / 保存并关闭共用，防止并发写盘重入
	const saveInProgressRef = useRef(false);
	// 保存请求进行中状态：UI 感知用，驱动保存按钮 loading
	const [saveInProgress, setSaveInProgress] = useState(false);
	/** 编辑器加载失败标记：加载失败时的占位提示内容禁止通过保存链路落盘 */
	const editorLoadErrorRef = useRef(false);
	/** 执行真正关闭的回调（由 onCloseTab 主体注入，避免相互依赖；支持指定来源组） */
	const performCloseTabRef = useRef<((tabId: string, fromGroupId?: string) => void) | null>(null);
	/** 最近关闭编辑器栈（reopenClosedEditor 用；记录 filePath + rootKey，容量 20） */
	const recentlyClosedRef = useRef<{ filePath: string; rootKey?: string }[]>([]);

	/** 清空最近关闭编辑器栈（工作区切换时避免重开旧工作区文件） */
	const clearRecentlyClosedEditors = useCallback(() => {
		recentlyClosedRef.current = [];
	}, []);

	const resolveEditorInlineDiff = useCallback(
		async (
			relPath: string,
			content: string,
			revealLine?: number,
			revealEndLine?: number,
			options?: AgentConversationFileOpenOptions
		): Promise<EditorInlineDiffState | null> => {
			if (!shell) {
				return null;
			}
			const normalizedRel = normalizeWorkspaceRelPath(relPath);
			const safeRevealLine =
				typeof revealLine === 'number' && Number.isFinite(revealLine) && revealLine > 0
					? Math.floor(revealLine)
					: undefined;
			const safeRevealEndLine =
				typeof revealEndLine === 'number' && Number.isFinite(revealEndLine) && revealEndLine > 0
					? Math.floor(revealEndLine)
					: undefined;
			const sourceDiff = typeof options?.diff === 'string' ? options.diff.trim() : '';
			const sourceAllowsReviewActions = options?.allowReviewActions === true;

			let previewDiff = sourceDiff;
			let originalContent = previewDiff ? await deriveOriginalContentFromUnifiedDiff(content, previewDiff) : null;
			let reviewMode: EditorInlineDiffState['reviewMode'] = 'readonly';

			if (currentId && sourceAllowsReviewActions) {
				try {
					const snapshotResult = (await shell.invoke('agent:getFileSnapshot', currentId, normalizedRel)) as
						| { ok: true; hasSnapshot: false }
						| { ok: true; hasSnapshot: true; previousContent: string | null }
						| { ok?: false };
					if (snapshotResult?.ok && snapshotResult.hasSnapshot) {
						originalContent = snapshotResult.previousContent ?? '';
						const { createTwoFilesPatch } = await import('diff');
						previewDiff = createTwoFilesPatch(
							snapshotResult.previousContent === null ? '/dev/null' : `a/${normalizedRel}`,
							`b/${normalizedRel}`,
							originalContent,
							content,
							'',
							'',
							{ context: 3 }
						).trim();
						reviewMode = 'snapshot';
					}
				} catch {
					/* ignore */
				}
			}

			if (!previewDiff || originalContent === null) {
				return null;
			}

			return {
				filePath: normalizedRel,
				originalContent,
				diff: previewDiff,
				revealLine: safeRevealLine,
				revealEndLine: safeRevealEndLine,
				reviewMode,
			};
		},
		[currentId, shell]
	);

	// 激活 tab 的 folder 键：主项目 tab 无 rootKey 字段（旧数据兼容），参考项目 tab 携带
	const activeRootKey = useMemo(
		() => openTabs.find((tab) => tab.id === activeTabId)?.rootKey ?? MAIN_ROOT_KEY,
		[openTabs, activeTabId]
	);

	// info 活动 tab 是否只读（虚拟文档 / 显式只读 tab）：所有写入链路的统一拦截依据
	const activeTabReadonly = useMemo(
		() => openTabs.find((tab) => tab.id === activeTabId)?.readonly === true,
		[openTabs, activeTabId]
	);

	// info 活动 tab 是否加载失败（占位内容）：与只读标记同为写入链路的统一拦截依据
	const activeTabLoadError = useMemo(
		() => openTabs.find((tab) => tab.id === activeTabId)?.loadError === true,
		[openTabs, activeTabId]
	);

	// info 活动 tab 是否处于媒体预览：预览无文本缓冲，保存/另存/还原必须拦截（避免写空内容覆盖源文件）
	const activeTabMediaPreview = useMemo(() => {
		const tab = openTabs.find((item) => item.id === activeTabId);
		return tab != null && isMediaPreviewActive(tab);
	}, [openTabs, activeTabId]);

	const loadFileIntoEditor = useCallback(
		async (
			relPath: string,
			revealLine?: number,
			revealEndLine?: number,
			options?: AgentConversationFileOpenOptions & {
				rootKey?: string;
				preserveInlineDiff?: boolean;
				/** 提交 diff 视图的右侧版本内容（旁路时同步进编辑器缓冲，保证 tab 内容与 diff 一致） */
				modifiedContent?: string;
				/** SVG 等媒体以文本方式打开（缺省走媒体预览，不读文本） */
				asText?: boolean;
			}
		) => {
			if (!shell) {
				return;
			}
			const requestId = ++editorLoadRequestRef.current;
			const normalizedRel = normalizeWorkspaceRelPath(relPath);
			const rootKey = options?.rootKey ?? MAIN_ROOT_KEY;
			// info 媒体预览 tab 不读取文本（二进制会被主进程拒绝并写占位）；SVG 文本模式例外
			if (isMediaPreviewPath(normalizedRel) && options?.asText !== true) {
				return;
			}
			// info inline diff 键：主项目保持纯 rel（agent diff 链路兼容），参考项目按 fileId 隔离，
			// info 外部文件按 ext 标识隔离（与 tab id 同一键空间，便于清态一致）
			const diffKey =
				rootKey === MAIN_ROOT_KEY
					? normalizedRel
					: rootKey === EXTERNAL_ROOT_KEY
						? externalFileIdFor(normalizedRel)
						: fileIdFor(rootKey, normalizedRel);
			// info 提交历史 diff 旁路：打开前已注入 hash^ ↔ hash 双版本 diff，加载流程不覆盖（保留提交对比视图）
			const preserveInlineDiff = options?.preserveInlineDiff === true;
			try {
				const r = (await shell.invoke('fs:readFile', normalizedRel, { rootKey })) as ReadFileDiskFields;
				if (requestId !== editorLoadRequestRef.current) {
					return;
				}
				if (r.ok && r.content !== undefined) {
					// info 加载成功清除失败标记，恢复保存链路
					editorLoadErrorRef.current = false;
					markTabLoadError(normalizedRel, false, rootKey);
					if (preserveInlineDiff) {
						// info diff 视图旁路：编辑器缓冲仍取内容（提交 diff 取传入版本 / HEAD diff 取磁盘内容作 modified 侧），
						// 但不清除打开前预注入的 inline diff（否则退化成普通可编辑文件）
						const bypassContent = typeof options?.modifiedContent === 'string' ? options.modifiedContent : r.content;
						setEditorValue(bypassContent);
						// info 旁路内容即该 tab 的缓冲真相（提交版本与 diff 右侧一致），强制落模型
						writeGroupModel?.(normalizedRel, rootKey, bypassContent, { force: true });
						return;
					}
					setEditorValue(r.content);
					// info 外部内容同步进共享模型：分组布局模型即缓冲，刷新/打开链路需写回（脏缓冲受保护不覆盖）
					writeGroupModel?.(normalizedRel, rootKey, r.content);
					// info 登记磁盘基线与元信息：保存时据此识别磁盘是否被外部改写，并按 mtime+size 短路整读
					/** 读盘元信息键（外部文件按绝对路径，其余按根 + 相对路径） */
					const diskKey = editorDiskMetaKey(normalizedRel, rootKey);
					setEditorDiskBaseline(diskKey, r.content);
					setEditorDiskMeta(diskKey, diskMetaFromRead(r));
					const inlineDiff =
						rootKey === MAIN_ROOT_KEY
							? await resolveEditorInlineDiff(normalizedRel, r.content, revealLine, revealEndLine, options)
							: null;
					if (requestId !== editorLoadRequestRef.current) {
						return;
					}
					setEditorInlineDiffState(diffKey, inlineDiff);
				} else if (r.ok === false && r.error === 'file-too-large') {
					// info 文件超过 2MB 上限：编辑器显示不可打开提示而非空白，同时阻断保存链路
					editorLoadErrorRef.current = true;
					markTabLoadError(normalizedRel, true, rootKey);
					setEditorValue(t('editor.fileTooLarge'));
					// info 占位提示落模型：分组面板按模型自持显示，占位必须写进模型才可见（保存被 loadError 拦截）
					writeGroupModel?.(normalizedRel, rootKey, t('editor.fileTooLarge'), { force: true });
					setEditorInlineDiffState(diffKey, null);
				} else if (r.ok === false && r.error === 'binary-file') {
					// info 二进制文件：编辑器显示不支持查看提示而非乱码，同时阻断保存链路
					editorLoadErrorRef.current = true;
					markTabLoadError(normalizedRel, true, rootKey);
					setEditorValue(t('editor.binaryFile'));
					writeGroupModel?.(normalizedRel, rootKey, t('editor.binaryFile'), { force: true });
					setEditorInlineDiffState(diffKey, null);
				} else {
					// info 读取失败：阻断保存链路，防止残留内容覆盖真实文件
					editorLoadErrorRef.current = true;
					markTabLoadError(normalizedRel, true, rootKey);
					setEditorValue('');
					writeGroupModel?.(normalizedRel, rootKey, '', { force: true });
					setEditorInlineDiffState(diffKey, null);
				}
			} catch (err) {
				if (requestId !== editorLoadRequestRef.current) {
					return;
				}
				// info 读取异常同样阻断保存链路，防止失败提示文案落盘
				editorLoadErrorRef.current = true;
				markTabLoadError(normalizedRel, true, rootKey);
				setEditorValue(t('app.readFileFailed', { detail: String(err) }));
				writeGroupModel?.(normalizedRel, rootKey, t('app.readFileFailed', { detail: String(err) }), { force: true });
				setEditorInlineDiffState(diffKey, null);
			}
		},
		[resolveEditorInlineDiff, setEditorInlineDiffState, shell, t, editorLoadRequestRef, setEditorValue, markTabLoadError, writeGroupModel]
	);

	const onLoadFile = useCallback(async () => {
		if (!shell || !filePath.trim()) {
			return;
		}
		// info 媒体预览由预览面板自行刷新 token；文本模式 SVG 仍走普通读盘
		if (activeTabMediaPreview) {
			return;
		}
		const rootKey = activeRootKey;
		// info inline diff 键与 loadFileIntoEditor 保持一致（主项目纯 rel / 参考项目 fileId / 外部文件 ext 标识）
		const diffKey =
			rootKey === MAIN_ROOT_KEY
				? filePath.trim()
				: rootKey === EXTERNAL_ROOT_KEY
					? externalFileIdFor(filePath.trim())
					: fileIdFor(rootKey, filePath.trim());
		try {
			const r = (await shell.invoke('fs:readFile', filePath.trim(), { rootKey })) as ReadFileDiskFields;
			if (r.ok && r.content !== undefined) {
				// info 加载成功清除失败标记，恢复保存链路
				editorLoadErrorRef.current = false;
				markTabLoadError(filePath.trim(), false, rootKey);
				setEditorValue(r.content);
				// info 重载后刷新磁盘基线与元信息，避免下一次保存误判为外部变更并按 mtime+size 短路
				/** 读盘元信息键（与首次打开同口径） */
				const diskKey = editorDiskMetaKey(filePath.trim(), rootKey);
				setEditorDiskBaseline(diskKey, r.content);
				setEditorDiskMeta(diskKey, diskMetaFromRead(r));
				const inlineDiff =
					rootKey === MAIN_ROOT_KEY ? await resolveEditorInlineDiff(filePath.trim(), r.content) : null;
				setEditorInlineDiffState(diffKey, inlineDiff);
			} else if (r.ok === false && r.error === 'file-too-large') {
				// info 文件超过 2MB 上限：编辑器显示不可打开提示，同时阻断保存链路
				editorLoadErrorRef.current = true;
				markTabLoadError(filePath.trim(), true, rootKey);
				setEditorValue(t('editor.fileTooLarge'));
				setEditorInlineDiffState(diffKey, null);
			} else if (r.ok === false && r.error === 'binary-file') {
				// info 二进制文件：编辑器显示不支持查看提示，同时阻断保存链路
				editorLoadErrorRef.current = true;
				markTabLoadError(filePath.trim(), true, rootKey);
				setEditorValue(t('editor.binaryFile'));
				setEditorInlineDiffState(diffKey, null);
			}
		} catch (e) {
			// info 读取异常同样阻断保存链路，防止失败提示文案落盘
			editorLoadErrorRef.current = true;
			markTabLoadError(filePath.trim(), true, rootKey);
			setEditorValue(t('app.readFileFailed', { detail: String(e) }));
			setEditorInlineDiffState(diffKey, null);
		}
	}, [shell, filePath, activeRootKey, activeTabMediaPreview, resolveEditorInlineDiff, setEditorInlineDiffState, setEditorValue, t, markTabLoadError]);

	/** 磁盘过期覆盖确认：保存前发现磁盘偏离基线时由用户决定是否强制保存 */
	const confirmStaleOverwrite = useCallback(
		(name: string): Promise<boolean> =>
			new Promise<boolean>((resolve) => {
				let settled = false;
				/** 只结算一次（Modal 关闭与按钮回调可能同时触发） */
				const finish = (value: boolean): void => {
					if (settled) {
						return;
					}
					settled = true;
					resolve(value);
				};
				Modal.confirm({
					title: t('editor.staleOnDiskTitle'),
					content: t('editor.staleOnDiskDesc', { name }),
					okText: t('editor.staleOnDiskOverwrite'),
					cancelText: t('editor.staleOnDiskCancel'),
					getContainer: getYunaRootPopupContainer,
					onOk: () => finish(true),
					onCancel: () => finish(false),
				});
			}),
		[t]
	);

	const onSaveFile = useCallback(async () => {
		if (!shell || !filePath.trim()) {
			return;
		}
		// info 媒体预览无文本缓冲：禁止保存以免空串覆盖源文件
		if (activeTabMediaPreview) {
			return;
		}
		// info 只读 tab（Git 错误虚拟文档等）永不落盘
		if (activeTabReadonly) {
			return;
		}
		// info 加载失败的占位内容禁止落盘（防大文件/二进制/文件缺失提示文案覆盖真实文件）：
		// info 以活动 tab 的 loadError 标记为权威依据，editorLoadErrorRef 为切换同步的旧链路兼容
		if (editorLoadErrorRef.current || activeTabLoadError) {
			return;
		}
		// info 写盘请求进行中直接忽略，防止重复触发导致并发写盘
		if (saveInProgressRef.current) {
			return;
		}
		saveInProgressRef.current = true;
		setSaveInProgress(true);
		try {
			// info 官方 onWillSave 参与链：写盘前触发（1500ms 熔断，失败/无模型不阻断 IDE 保存）
			const savedMonacoPath = workspaceRelativeFileUrl(workspace, filePath.trim());
			if (savedMonacoPath) {
				await runIdeWillSaveParticipants(savedMonacoPath);
			}
			// info 内容真相源：分组布局直接读 tab 共享模型缓冲（vscode textFileEditorModel 语义），
			// info 单值缓冲仅作无组布局回退；二者不一致时以模型为准（参与链改写后读最新缓冲）
			const contentToWrite = resolveGroupModel?.(activeTabId ?? '')?.getValue() ?? editorValue;
			// info 保存前对账磁盘：磁盘内容偏离基线说明被外部/模型改写，需用户确认强制覆盖
			const baseline = activeTabId ? getEditorDiskBaseline(activeTabId) : undefined;
			/** 该 tab 打开/上次保存登记的磁盘元信息（mtime+size 对账基线） */
			const diskMeta = activeTabId ? getEditorDiskMeta(activeTabId) : undefined;
			/** 磁盘当前内容（读取失败/二进制时保持 undefined） */
			let diskContent: string | undefined;
			/** 磁盘文件是否已被删除 */
			let diskMissing = false;
			/** 是否需要整读磁盘：mtime+size 与基线一致即短路，省去一次整读 */
			let needDiskRead = true;
			if (diskMeta) {
				try {
					const stat = (await shell.invoke('fs:stat', filePath.trim(), {
						rootKey: activeRootKey,
					})) as { ok?: boolean; size?: number; mtimeMs?: number };
					if (stat?.ok === true && isDiskUnchangedSince(diskMeta, stat)) {
						needDiskRead = false;
					}
				} catch {
					// info 元信息读取失败：退回整读对账（宁多读一次，不误判未变）
				}
			}
			if (needDiskRead) {
				try {
					const disk = (await shell.invoke('fs:readFile', filePath.trim(), {
						rootKey: activeRootKey,
					})) as { ok?: boolean; content?: string; error?: string };
					if (disk?.ok && typeof disk.content === 'string') {
						diskContent = disk.content;
					} else if (disk?.ok === false && disk.error === 'not-found') {
						diskMissing = true;
					}
				} catch {
					// info 磁盘读取失败不阻断保存，写入结果仍由 fs:writeFile 返回兜底
				}
			}
			const staleOnDisk =
				needDiskRead &&
				baseline !== undefined &&
				((diskContent !== undefined && diskContent !== baseline) || diskMissing);
			if (staleOnDisk && diskContent !== contentToWrite) {
				const overwrite = await confirmStaleOverwrite(
					displayNameFor(folders, activeRootKey, filePath.trim())
				);
				if (!overwrite) {
					return;
				}
			}
			/** 共享写盘核心结果（写盘 + 保存版本登记 + 磁盘基线更新） */
			const saveResult = await saveFileCore({
				shell,
				filePath: filePath.trim(),
				content: contentToWrite,
				rootKey: activeRootKey,
				readonlyGlobs,
				baselineKey: activeTabId ?? undefined,
				onSaved: activeTabId ? () => onTabSaved?.(activeTabId) : undefined,
				onWriteError: (error) =>
					voidShellDebugLog('editor-save-write-failed', { filePath: filePath.trim(), error }),
			});
			// info 写盘失败保持 dirty 状态，不弹保存成功提示，避免假成功误导
			if (!saveResult.ok) {
				// 只读目标命中主进程 glob 门禁：给出可见提示（其余失败维持静默调试日志）
				if (saveResult.error === 'path-readonly') {
					message.error(t('explorer.errTargetReadonly'));
				}
				return;
			}
			// info 写盘成功：清 dirty 与 draft（保存版本登记与基线由共享核心完成）
			setOpenTabs((prev) =>
				prev.map((tab) => (tab.id === activeTabId ? { ...tab, dirty: false, draft: undefined } : tab))
			);
			// info 广播官方 didSave 事件（工作区文件保存换算 file:// 串，与扩展侧文档标识一致）
			if (savedMonacoPath) {
				void notifyIdeDocumentSaved(savedMonacoPath);
			}
			setSaveToastKey((k) => k + 1);
			setSaveToastVisible(true);
			setTimeout(() => setSaveToastVisible(false), 1900);
			// info 保存后仅刷新 git 状态：不再重算并写回 inline diff，
			// info 避免有未提交变更的文件在保存后被强制翻回只读 diff（只读与 dirty/保存解耦）
			if (activeRootKey === MAIN_ROOT_KEY) {
				await refreshGit();
			} else {
				setEditorInlineDiffState(
					activeRootKey === EXTERNAL_ROOT_KEY
						? externalFileIdFor(filePath.trim())
						: fileIdFor(activeRootKey, filePath.trim()),
					null
				);
			}
		} finally {
			saveInProgressRef.current = false;
			setSaveInProgress(false);
		}
	}, [
		shell,
		filePath,
		editorValue,
		activeTabId,
		activeRootKey,
		activeTabReadonly,
		activeTabLoadError,
		activeTabMediaPreview,
		resolveGroupModel,
		onTabSaved,
		setOpenTabs,
		setSaveToastKey,
		setSaveToastVisible,
		refreshGit,
		setEditorInlineDiffState,
		confirmStaleOverwrite,
		folders,
		readonlyGlobs,
		workspace,
		t,
	]);

	const openFileInTab = useCallback(
		async (
			rel: string,
			revealLine?: number,
			revealEndLine?: number,
			opts?: {
				background?: boolean;
				rootKey?: string;
				preserveInlineDiff?: boolean;
				/** 提交 diff 视图的右侧版本内容（透传 loadFileIntoEditor 同步编辑器缓冲） */
				modifiedContent?: string;
				/** 显式落组（拖放等需指定承载组的链路）：缺省按活动组及其锁定回落语义 */
				targetGroupId?: string;
				/** 定位列（1-based，UTF-16）：提供时按匹配区间选中匹配文本 */
				revealColumn?: number;
				/** 定位结束列（1-based，UTF-16） */
				revealEndColumn?: number;
				/** 启动恢复场景：不因打开文件而翻转布局（保持首帧偏好） */
				skipLayoutFlip?: boolean;
			} & AgentConversationFileOpenOptions
		) => {
			if (!shell) return;
			// info tab 身份三轨制：主项目 tab:<rel>（旧格式兼容），参考项目 tab:ref:<rootKey>:<rel>，
			// info 外部文件（工作区外拖入）tab:ext:<绝对路径>
			const rootKey = opts?.rootKey;
			const isExternalFile = rootKey === EXTERNAL_ROOT_KEY;
			const tid = isExternalFile ? externalFileIdFor(rel) : fileIdFor(rootKey ?? MAIN_ROOT_KEY, rel);
			// info 已存在的 SVG tab 可能处于文本模式：重开时沿用并读取文本，否则保持媒体预览
			const existingTab = openTabs.find((item) => item.id === tid);
			const mediaAsText = existingTab?.mediaAsText === true;
			const background = opts?.background === true;
			// info 预览态判定：enablePreview 开启时以预览打开（组内旧预览被替换）；显式 diff 旁路/定位跳转直接转正；
			// info 强制固定（资源管理器双击转正）与外部文件拖入恒以固定标签打开
			const previewMode = !isExternalFile && enablePreview && !opts?.diff && revealLine == null && opts?.forcePinned !== true;
			// info 参考项目 tab 预计算消歧展示名（项目名 • 相对路径）
			const displayName =
				rootKey && rootKey !== MAIN_ROOT_KEY
					? displayNameFor(folders, rootKey, rel)
					: undefined;
			setOpenTabs((prev) => {
				if (prev.some((t2) => t2.id === tid)) {
					return prev;
				}
				const mdView = initialMarkdownViewForTab(rel);
				return [
					...prev,
					{
						id: tid,
						filePath: rel,
						dirty: false,
						...(rootKey && rootKey !== MAIN_ROOT_KEY ? { rootKey } : {}),
						...(displayName ? { displayName } : {}),
						...(mdView != null ? { markdownView: mdView } : {}),
					},
				];
			});
			// info 打开落组（锁定组回落语义）：活动组锁定时按叶序回落第一个未锁定组；
			// info 全部锁定时在活动组右侧新建未锁定组承载（锁定组不接收新打开的编辑器）
			// info 显式落组优先：拖放链路在同一次事件内先建组/激活，但 editorGroups.activeGroupId
			// info 是渲染快照，同批内读到的仍是拖放前的活动组，故必须由调用方显式指定目标组
			let openTargetId: string | null =
				opts?.targetGroupId ?? (editorGroups ? editorGroups.activeGroupId : null);
			if (editorGroups && openTargetId) {
				const activeGroupModel = editorGroups.getGroup(openTargetId);
				if (activeGroupModel?.locked) {
					const leafOrder = openGroupLeafOrder?.() ?? editorGroups.groups.map((g) => g.id);
					const fallbackId = resolveOpenTargetGroupId(editorGroups.groups, openTargetId, leafOrder);
					openTargetId = fallbackId ?? editorGroups.addGroup(editorGroups.activeGroupId, 'right', {});
					if (openTargetId !== editorGroups.activeGroupId) {
						editorGroups.activateGroup(openTargetId);
					}
				}
			}
			// info 预览替换同步判定（与 openEditorInGroup 共用同一 helper，防条件漂移）：
			// info 被替换预览若已脏则先转正保留（脏编辑器不因替换丢弃），干净则开打后按终关语义出池
			const targetGroup = editorGroups && openTargetId ? editorGroups.getGroup(openTargetId) : null;
			const replacedPreviewId = targetGroup ? computeReplacedPreview(targetGroup, tid, previewMode) : null;
			const replacedTabDirty = replacedPreviewId
				? (openTabs.find((t2) => t2.id === replacedPreviewId)?.dirty ?? false)
				: false;
			if (replacedPreviewId && replacedTabDirty && editorGroups && openTargetId) {
				editorGroups.keepEditor(openTargetId, replacedPreviewId);
			}
			if (editorGroups && openTargetId) {
				// info 组感知打开：登记到目标组并激活（组 activeTabId 经桥接生效）；后台打开同链路仅不激活全局单值
				editorGroups.openEditorInGroup(openTargetId, tid, { preview: previewMode });
			}
			if (replacedPreviewId && !replacedTabDirty) {
				// info 跨组同 id 保护：路径派生 tab id 可被其他组同时持有（拆分复制），
				// info 仅当除本组外无组再持有时才终关（出池 + 释放共享模型），否则仅本组引用随替换移除
				const otherGroupHolds = editorGroups
					? editorGroups.groups.some(
							(g) => g.id !== openTargetId && g.tabIds.includes(replacedPreviewId)
						)
					: false;
				if (!otherGroupHolds) {
					// info 被替换干净预览终关：出池 + 释放共享模型与缓存 + 清 inline diff 状态
					// info 池残留会阻挡空态引导判定并令组内 mru 回退命中悬空 id（幽灵编辑器根因）
					onTabClosed?.(replacedPreviewId);
					clearEditorDiskMeta(replacedPreviewId);
					setOpenTabs((prev) => prev.filter((t2) => t2.id !== replacedPreviewId));
					setEditorInlineDiffState(replacedPreviewId.replace(/^tab:/, ''), null);
				}
			}
			if (background) {
				return;
			}
			setActiveTabId(tid);
			setFilePath(rel);
			// info agent 布局下打开文件切到编辑器是用户显式交互语义；启动恢复场景（skipLayoutFlip）不翻转
			if (layoutMode === 'agent' && !opts?.skipLayoutFlip) {
				setLayoutMode('editor');
			}
			const s =
				typeof revealLine === 'number' && Number.isFinite(revealLine) && revealLine > 0
					? Math.floor(revealLine)
					: null;
			// info 归一化定位区间（非法值回落/排序/剔列）：全局路径与 tab 携带路径共用同一份
			const revealRange = normalizePendingReveal(
				revealLine,
				revealEndLine,
				opts?.revealColumn,
				opts?.revealEndColumn,
			);
			// info tab 携带路径：区间挂到目标 tab 字段（与打开请求同生命周期），由承载该 tab 的
			// info 编辑器实例在模型就绪后消费一次并清除——分组布局下不依赖全局单例编辑器引用
			if (revealRange) {
				setOpenTabs((prev) =>
					prev.map((tab) => (tab.id === tid ? { ...tab, pendingReveal: revealRange } : tab)),
				);
			}
			// info 双路径去重：归一化区间存在时必已挂 tab 字段（revealLine 有效则区间必非空），
			// info 全局 ref 一律清空不写值，避免同一次带行打开被双路径各消费一次
			// info（重复 setSelection + 两份高亮装饰）；bumpReveal 仍触发但 revealTick effect
			// info 读到空 ref 自然空转，全局路径保留给不经 openFileInTab 的写入方
			pendingEditorHighlightRangeRef.current = null;
			try {
				await loadFileIntoEditor(rel, revealLine, revealEndLine, { ...opts, rootKey, asText: mediaAsText });
				// info 内容已写入（state/共享模型）后再触发定位：避免在旧内容/空模型上提前定位并清空待定位区间
				if (s != null) {
					bumpReveal?.();
				}
			} catch (err) {
				setEditorValue(t('app.readFileFailed', { detail: String(err) }));
				setEditorInlineDiffState(rel, null);
			}
		},
		[
			layoutMode,
			folders,
			loadFileIntoEditor,
			setEditorInlineDiffState,
			shell,
			t,
			setOpenTabs,
			setActiveTabId,
			setFilePath,
			setLayoutMode,
			pendingEditorHighlightRangeRef,
			bumpReveal,
			setEditorValue,
			editorGroups,
			enablePreview,
			openTabs,
			onTabClosed,
			openGroupLeafOrder,
		]
	);

	/**
	 * 打开只读虚拟文档（Git 错误输出等）：内容由调用方在内存提供，
	 * 走 git-error 虚拟根键不落盘、不参与布局持久化恢复，编辑器进入只读模式。
	 */
	const openVirtualDocInTab = useCallback(
		(
			tabId: string,
			content: string,
			displayLabel: string,
			opts?: { background?: boolean; language?: string; targetGroupId?: string }
		) => {
			setOpenTabs((prev) => {
				if (prev.some((t2) => t2.id === tabId)) {
					return prev;
				}
				return [
					...prev,
					{
						id: tabId,
						filePath: tabId.slice(`tab:${GIT_ERROR_ROOT_KEY}:`.length),
						dirty: false,
						rootKey: GIT_ERROR_ROOT_KEY,
						readonly: true,
						virtualContent: {
							uri: `git-error:///${tabId}`,
							language: opts?.language ?? 'plaintext',
						},
						displayName: displayLabel,
					},
				];
			});
			const openTargetId: string | null =
				opts?.targetGroupId ?? (editorGroups ? editorGroups.activeGroupId : null);
			if (editorGroups && openTargetId) {
				editorGroups.openEditorInGroup(openTargetId, tabId, { preview: false });
			}
			if (opts?.background === true) {
				return;
			}
			setActiveTabId(tabId);
			setFilePath(tabId.slice(`tab:${GIT_ERROR_ROOT_KEY}:`.length));
			if (layoutMode === 'agent') {
				setLayoutMode('editor');
			}
			pendingEditorHighlightRangeRef.current = null;
			// info 虚拟文档内容直写共享模型：编辑器的分组面板按模型渲染，绕过 fs:readFile
			setEditorValue(content);
			writeGroupModel?.(
				tabId.slice(`tab:${GIT_ERROR_ROOT_KEY}:`.length),
				GIT_ERROR_ROOT_KEY,
				content,
				{ force: true }
			);
			setEditorInlineDiffState(tabId, null);
		},
		[
			editorGroups,
			layoutMode,
			pendingEditorHighlightRangeRef,
			setActiveTabId,
			setEditorInlineDiffState,
			setEditorValue,
			setFilePath,
			setLayoutMode,
			setOpenTabs,
			writeGroupModel,
		]
	);

	/** 执行真正关闭：池过滤 + 组状态清理 + 全局单值按活动组新焦点回退（dirty 确认通过后走此路径） */
	const performCloseTab = useCallback(
		(tabId: string, fromGroupId?: string) => {
			voidShellDebugLog('editor-file-tab-close', {
				tabId,
				activeTabId,
				openTabIds: openTabs.map((t2) => t2.id),
			});
			const idx = openTabs.findIndex((t2) => t2.id === tabId);
			if (idx < 0) {
				voidShellDebugLog('editor-file-tab-close-miss', { tabId, activeTabId });
				return;
			}
			const closingTab = openTabs[idx];
			// info 组感知：tab 可被多组持有（拆分复制），仅从来源组移除引用；
			// info 最后一个持有组移除后才出池并记录最近关闭（组内关闭不影响其他组同文件）
			const holderGroups = editorGroups?.groups.filter((g) => g.tabIds.includes(tabId)) ?? [];
			if (editorGroups && holderGroups.length > 0) {
				const targetGroupId =
					fromGroupId && holderGroups.some((g) => g.id === fromGroupId) ? fromGroupId : holderGroups[0].id;
				const isFocusedClose = targetGroupId === editorGroups.activeGroupId && tabId === activeTabId;
				// info 记录关闭记录仅在完全关闭（无组再持有）时进行
				if (holderGroups.length === 1) {
					recentlyClosedRef.current = [
						{ filePath: closingTab.filePath, ...(closingTab.rootKey ? { rootKey: closingTab.rootKey } : {}) },
						...recentlyClosedRef.current,
					].slice(0, 20);
				}
				editorGroups.removeEditorFromGroup(targetGroupId, tabId);
				if (!isFocusedClose) {
					// info 非焦点组活动 tab：仅组引用清理，全局单值不动
					if (holderGroups.length === 1) {
						// info 池移除即终关：释放该 tab 的共享模型与缓存（延迟等编辑器卸载）
						onTabClosed?.(tabId);
						clearEditorDiskMeta(tabId);
						// info 函数式更新：批量关闭同批多次触发时旧快照会互相覆盖（残留幽灵 tab 挡住空态引导）
						setOpenTabs((prev) => prev.filter((t2) => t2.id !== tabId));
						setEditorInlineDiffState(tabId.replace(/^tab:/, ''), null);
					}
					return;
				}
				// info 焦点组活动 tab 被关：全局单值回退到该组剩余编辑器（mru 最近优先）
				const closedGroup = editorGroups.getGroup(targetGroupId);
				const remainingIds = closedGroup?.tabIds.filter((t2) => t2 !== tabId) ?? [];
				const nextTabId = closedGroup?.mru.filter((t2) => t2 !== tabId).find((t2) => remainingIds.includes(t2)) ?? remainingIds[remainingIds.length - 1] ?? null;
				const nextTab = nextTabId ? openTabs.find((t2) => t2.id === nextTabId) : null;
				if (holderGroups.length === 1) {
					// info 池移除即终关：释放该 tab 的共享模型与缓存（延迟等编辑器卸载）
					onTabClosed?.(tabId);
					clearEditorDiskMeta(tabId);
					// info 函数式更新：批量关闭同批多次触发时旧快照会互相覆盖（残留幽灵 tab 挡住空态引导）
					setOpenTabs((prev) => prev.filter((t2) => t2.id !== tabId));
					setEditorInlineDiffState(tabId.replace(/^tab:/, ''), null);
				}
				if (nextTab) {
					setFilePath(nextTab.filePath);
					// info 内容真相源：组内剩余 tab 优先读共享模型缓冲，draft 仅无组布局回退
					const nextModel = resolveGroupModel?.(nextTab.id);
					if (nextModel) {
						editorLoadErrorRef.current = false;
						setEditorValue(nextModel.getValue());
					} else if (typeof nextTab.draft === 'string') {
						// info 恢复缓冲时按目标 tab 同步加载失败标记，占位缓冲保持保存拦截
						editorLoadErrorRef.current = nextTab.loadError === true;
						setEditorValue(nextTab.draft);
					} else {
						void loadFileIntoEditor(nextTab.filePath, undefined, undefined, {
							rootKey: nextTab.rootKey,
						});
					}
				} else {
					setFilePath('');
					setEditorValue('');
					editorLoadErrorRef.current = false;
				}
				return;
			}
			// info 记录关闭记录（重新打开最近关闭编辑器的数据源；LIFO 上限 20）
			recentlyClosedRef.current = [
				{ filePath: closingTab.filePath, ...(closingTab.rootKey ? { rootKey: closingTab.rootKey } : {}) },
				...recentlyClosedRef.current,
			].slice(0, 20);
			// 无组服务（agent 布局等）：退化为旧单组逻辑
			const nextTabs = openTabs.filter((t2) => t2.id !== tabId);
			// info 池移除即终关：释放该 tab 的共享模型与缓存（延迟等编辑器卸载）
			onTabClosed?.(tabId);
			clearEditorDiskMeta(tabId);
			// info 函数式更新：批量关闭同批多次触发时旧快照会互相覆盖（残留幽灵 tab 挡住空态引导）
			setOpenTabs((prev) => prev.filter((t2) => t2.id !== tabId));
			setEditorInlineDiffState(tabId.replace(/^tab:/, ''), null);

			if (tabId !== activeTabId) {
				return;
			}
			const newActive = nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null;
			setActiveTabId(newActive?.id ?? null);
			if (newActive) {
				setFilePath(newActive.filePath);
				// info 相邻激活页优先恢复未保存缓冲（与切页路径一致，防关闭引发重读丢修改）
				if (typeof newActive.draft === 'string') {
					// info 恢复缓冲时按目标 tab 同步加载失败标记，占位缓冲保持保存拦截
					editorLoadErrorRef.current = newActive.loadError === true;
					setEditorValue(newActive.draft);
				} else {
					void loadFileIntoEditor(newActive.filePath, undefined, undefined, {
						rootKey: newActive.rootKey,
					});
				}
			} else {
				setFilePath('');
				setEditorValue('');
				// info 无激活页时清除加载失败标记，避免误拦后续打开文件的保存
				editorLoadErrorRef.current = false;
			}
			void closingTab;
		},
		[openTabs, activeTabId, loadFileIntoEditor, setEditorInlineDiffState, setOpenTabs, setActiveTabId, setFilePath, setEditorValue, editorGroups, resolveGroupModel, onTabClosed]
	);

	// info 每次渲染同步最新关闭实现到 ref，供确认回调安全调用而不依赖其闭包时序
	performCloseTabRef.current = performCloseTab;

	/** 重新打开最近关闭的编辑器：弹栈并按原 rootKey 归属走 openFileInTab 打开链路（栈空 no-op） */
	const reopenClosedEditor = useCallback(() => {
		const rec = recentlyClosedRef.current.shift();
		if (!rec) return;
		void openFileInTab(rec.filePath, undefined, undefined, { rootKey: rec.rootKey });
	}, [openFileInTab]);

	/** 关闭 tab 入口：dirty 或有 draft 时先弹确认，干净 tab 直接关闭（groupId 为关闭发起组，透传组感知关闭） */
	const onCloseTab = useCallback(
		(tabId: string, groupId?: string) => {
			const tab = openTabs.find((t2) => t2.id === tabId);
			if (tab && (tab.dirty || typeof tab.draft === 'string')) {
				const basename = tab.filePath.split(/[\\/]/).pop() ?? tab.filePath;
				// info 记录待确认目标并打开确认弹窗，等待用户选择保存/丢弃/取消
				setCloseDirtyConfirm({
					pendingCloseTabId: tabId,
					pendingCloseGroupId: groupId ?? null,
					closeDirtyFileName: basename,
				});
				return;
			}
			performCloseTab(tabId, groupId);
		},
		[openTabs, performCloseTab]
	);

	/** 确认弹窗取消：仅关闭弹窗，tab 保持打开 */
	const cancelCloseDirty = useCallback(() => {
		setCloseDirtyConfirm({ pendingCloseTabId: null, pendingCloseGroupId: null, closeDirtyFileName: '' });
	}, []);

	/** 确认弹窗-直接关闭：丢弃未保存内容并关闭 tab（仅从发起组移除） */
	const discardAndCloseDirty = useCallback(() => {
		const tabId = closeDirtyConfirm.pendingCloseTabId;
		const groupId = closeDirtyConfirm.pendingCloseGroupId ?? undefined;
		setCloseDirtyConfirm({ pendingCloseTabId: null, pendingCloseGroupId: null, closeDirtyFileName: '' });
		if (tabId) {
			performCloseTabRef.current?.(tabId, groupId);
		}
	}, [closeDirtyConfirm.pendingCloseTabId, closeDirtyConfirm.pendingCloseGroupId]);

	/** 确认弹窗-保存并关闭：先落盘当前编辑内容，成功后关闭 tab（失败保持打开等待重试） */
	const saveAndCloseDirty = useCallback(async () => {
		const tabId = closeDirtyConfirm.pendingCloseTabId;
		// info 与 Ctrl+S / 保存按钮共用防重入标志，任一保存请求进行中直接忽略
		if (!tabId || saveInProgressRef.current) {
			return;
		}
		const tab = openTabs.find((t2) => t2.id === tabId);
		const targetPath = tab?.filePath.trim();
		if (!shell || !tab || !targetPath) {
			return;
		}
		// info 只读 tab 永不落盘：直接关闭，不经写盘链路
		if (tab.readonly === true) {
			setCloseDirtyConfirm({ pendingCloseTabId: null, pendingCloseGroupId: null, closeDirtyFileName: '' });
			performCloseTabRef.current?.(tabId, closeDirtyConfirm.pendingCloseGroupId ?? undefined);
			return;
		}
		// info 加载失败的占位内容禁止落盘（防大文件/二进制提示文案覆盖真实文件）
		if (editorLoadErrorRef.current || tab.loadError === true) {
			return;
		}
		saveInProgressRef.current = true;
		setSaveInProgress(true);
		try {
			// info 官方 onWillSave 参与链：保存并关闭链路与 Ctrl+S 同契约（熔断后继续写盘）
			const willSavePath = workspaceRelativeFileUrl(workspace, targetPath);
			if (willSavePath) {
				await runIdeWillSaveParticipants(willSavePath);
			}
			// info 内容真相源：分组布局读共享模型缓冲，无模型回退 legacy draft（参与链改写后读最新缓冲）
			const contentToSave = resolveGroupModel?.(tabId)?.getValue() ?? tab.draft ?? '';
			/** 共享写盘核心结果（写盘 + 保存版本登记 + 磁盘基线更新） */
			const saveResult = await saveFileCore({
				shell,
				filePath: targetPath,
				content: contentToSave,
				rootKey: tab.rootKey,
				readonlyGlobs,
				baselineKey: tabId,
				onSaved: () => onTabSaved?.(tabId),
				onWriteError: (error) =>
					voidShellDebugLog('editor-save-and-close-write-failed', { filePath: targetPath, error }),
			});
			if (!saveResult.ok) {
				// 只读目标命中主进程 glob 门禁：给出可见提示（其余失败维持静默调试日志）
				if (saveResult.error === 'path-readonly') {
					message.error(t('explorer.errTargetReadonly'));
				}
				return;
			}
			// info 落盘成功后清 dirty 与 draft（保存版本登记与基线由共享核心完成）
			setOpenTabs((prev) =>
				prev.map((t2) => (t2.id === tabId ? { ...t2, dirty: false, draft: undefined } : t2))
			);
			// info 广播官方 didSave 事件（保存并关闭链路与 Ctrl+S 同契约）
			if (willSavePath) {
				void notifyIdeDocumentSaved(willSavePath);
			}
			// info 关闭的是当前激活页时，同步编辑器内容到落盘值，避免关闭后下一页加载前闪现旧内容
			if (tabId === activeTabId) {
				setEditorValue(contentToSave);
			}
			setCloseDirtyConfirm({ pendingCloseTabId: null, pendingCloseGroupId: null, closeDirtyFileName: '' });
			setSaveToastKey((k) => k + 1);
			setSaveToastVisible(true);
			setTimeout(() => setSaveToastVisible(false), 1900);
			await refreshGit();
			performCloseTabRef.current?.(tabId, closeDirtyConfirm.pendingCloseGroupId ?? undefined);
		} finally {
			saveInProgressRef.current = false;
			setSaveInProgress(false);
		}
	}, [
		closeDirtyConfirm.pendingCloseTabId,
		closeDirtyConfirm.pendingCloseGroupId,
		openTabs,
		shell,
		activeTabId,
		setOpenTabs,
		setEditorValue,
		setSaveToastKey,
		setSaveToastVisible,
		refreshGit,
		resolveGroupModel,
		onTabSaved,
		readonlyGlobs,
		workspace,
		t,
	]);

	const onSelectTab = useCallback(
		async (tabId: string) => {
			setActiveTabId(tabId);
			const tab = openTabs.find((t2) => t2.id === tabId);
			if (tab) {
				setFilePath(tab.filePath);
				pendingEditorHighlightRangeRef.current = null;
				// info 内容真相源：分组布局优先读共享模型缓冲（切页零拷贝，模型本体即未保存内容）
				const groupModel = resolveGroupModel?.(tabId);
				if (groupModel) {
					// info 模型即内容真相源，但加载失败占位模型仍需保持保存拦截（按目标 tab 同步标记）
					editorLoadErrorRef.current = tab.loadError === true;
					setEditorValue(groupModel.getValue());
					// info 模型缓冲含编辑态内容，inline diff 保持现状不重算
					return;
				}
				// info 无模型时按未保存 draft 恢复缓冲内容，跳过磁盘重读，避免未保存修改被覆盖
				if (typeof tab.draft === 'string') {
					// info 恢复缓冲时按目标 tab 同步加载失败标记，占位缓冲保持保存拦截
					editorLoadErrorRef.current = tab.loadError === true;
					setEditorValue(tab.draft);
					// info inline diff 基于磁盘原文与打开时内容派生，draft 属编辑态内容，恢复时保持 diff 现状不重算
					return;
				}
				void loadFileIntoEditor(tab.filePath, undefined, undefined, {
					rootKey: tab.rootKey,
					asText: tab.mediaAsText === true,
				});
			}
		},
		[openTabs, loadFileIntoEditor, setActiveTabId, setFilePath, pendingEditorHighlightRangeRef, setEditorValue, resolveGroupModel]
	);

	const appendEditorTerminal = useCallback(
		async (opts?: { cwdRel?: string; mise?: boolean }) => {
			if (editorTerminalCreateLockRef.current || !shell) {
				return;
			}
			editorTerminalCreateLockRef.current = true;
			/** 创建发起时的工作区代次（切换后过期结果需回收） */
			const createEpoch = editorTerminalWorkspaceEpochRef?.current ?? 0;
			/** 本次创建发起的 nonce */
			let createdNonce: string | null = null;
			try {
				// mise 终端：传标记由主进程注入 mise 环境；标题区分显示
				// info cwd 支持绝对路径（主进程 resolveTerminalCwd 直通）——多根工作区选择文件夹后传 folder.absPath
				const payload: Record<string, unknown> = {};
				if (opts?.cwdRel) {
					payload.cwd = opts.cwdRel;
				}
				if (opts?.mise) {
					payload.mise = true;
					payload.title = t('app.miseTerminalTitle');
				}
				// info shell integration：渲染层生成 nonce 随会话下发（开关关闭时不下发，回落启发式）
				if (loadTerminalSettings().shellIntegration?.enabled !== false) {
					const nonce = createShellIntegrationNonce();
					payload.shellIntegration = { enabled: true, nonce };
					createdNonce = nonce;
					pendingShellIntegrationNonceRef.current = nonce;
				}
				const r = (await shell.invoke(
					'term:sessionCreate',
					Object.keys(payload).length > 0 ? payload : undefined
				)) as {
					ok: boolean;
					session?: { id: string };
					error?: string;
				};
				// 工作区切换/面板关闭后返回的过期会话：直接终止并丢弃，避免串入新工作区
				if ((editorTerminalWorkspaceEpochRef?.current ?? 0) !== createEpoch) {
					if (r?.ok && r.session?.id) {
						void shell.invoke('term:sessionKill', r.session.id).catch(() => undefined);
					}
					if (createdNonce && pendingShellIntegrationNonceRef.current === createdNonce) {
						pendingShellIntegrationNonceRef.current = null;
					}
					return;
				}
				if (!r.ok || !r.session?.id) {
					if (createdNonce && pendingShellIntegrationNonceRef.current === createdNonce) {
						pendingShellIntegrationNonceRef.current = null;
					}
					return;
				}
				// info nonce 以会话 id 登记，供引擎装配时取回做 OSC 校验
				if (createdNonce) {
					registerShellIntegrationNonce(r.session.id, createdNonce);
					if (pendingShellIntegrationNonceRef.current === createdNonce) {
						pendingShellIntegrationNonceRef.current = null;
					}
				}
				setEditorTerminalSessions((prev) => {
					const n = prev.length + 1;
					return [...prev, { id: r.session!.id, title: opts?.mise ? t('app.miseTerminalTitle') : t('app.terminalTabN', { n: String(n) }) }];
				});
				setActiveEditorTerminalId(r.session.id);
			} finally {
				// 仅当前代次负责释放锁，避免过期创建清掉新工作区创建的锁
				if ((editorTerminalWorkspaceEpochRef?.current ?? 0) === createEpoch) {
					editorTerminalCreateLockRef.current = false;
				}
			}
		},
		[shell, t, editorTerminalCreateLockRef, pendingShellIntegrationNonceRef, editorTerminalWorkspaceEpochRef, setEditorTerminalSessions, setActiveEditorTerminalId]
	);

	const closeEditorTerminalPanel = useCallback(() => {
		// 代次递增：终止在途创建结果，避免面板关闭后旧会话落入会话列表
		if (editorTerminalWorkspaceEpochRef) {
			editorTerminalWorkspaceEpochRef.current += 1;
		}
		editorTerminalCreateLockRef.current = false;
		// 在 state updater 之外终止当前会话，避免 StrictMode/并发重放重复 kill
		const currentSessions = editorTerminalSessionsRef?.current ?? [];
		if (shell) {
			for (const s of currentSessions) {
				void shell.invoke('term:sessionKill', s.id).catch(() => undefined);
			}
		}
		if (editorTerminalSessionsRef) {
			editorTerminalSessionsRef.current = [];
		}
		setEditorTerminalSessions([]);
		setActiveEditorTerminalId(null);
		setEditorTerminalVisible(false);
	}, [
		shell,
		editorTerminalCreateLockRef,
		editorTerminalWorkspaceEpochRef,
		editorTerminalSessionsRef,
		setEditorTerminalSessions,
		setActiveEditorTerminalId,
		setEditorTerminalVisible,
	]);

	const closeWorkspaceFolder = useCallback(async () => {
		if (!shell) {
			setWorkspacePickerOpen(true);
			return;
		}
		const cr = (await shell.invoke('workspace:closeFolder')) as {
			ok?: boolean;
			error?: string;
			bots?: string[];
		};
		if (cr?.ok === false && cr.error === 'bound-by-bots') {
			// info 硬拦截：被 SA 助手绑定的工作区先解绑才能关闭；工作区状态保持不变
			window.dispatchEvent(
				new CustomEvent(WORKSPACE_BINDING_BLOCKED_EVENT, {
					detail: { path: workspace || '', bots: cr.bots || [] },
				})
			);
			return;
		}
		clearWorkspaceConversationState();
		closeEditorTerminalPanel();
		// info 编辑器标签/模型/分组由 AppMainWorkspace 的工作区切换清理统一处理（保留旧 tab 供模型释放）
		setWorkspace(null);
		await refreshThreads();
		await refreshGit();
	}, [
		shell,
		clearWorkspaceConversationState,
		closeEditorTerminalPanel,
		refreshThreads,
		refreshGit,
		setWorkspace,
		setWorkspacePickerOpen,
	]);

	const fileMenuNewFile = useCallback(async () => {
		if (!shell || !workspace) {
			return;
		}
		const r = (await shell.invoke('fs:pickSaveFile', {
			defaultName: 'Untitled.txt',
			title: t('app.fileMenu.newFileSaveTitle'),
		})) as { ok?: boolean; relPath?: string };
		if (!r?.ok || !r.relPath) {
			return;
		}
		await shell.invoke('fs:writeFile', r.relPath, '');
		await openFileInTab(r.relPath);
	}, [shell, workspace, t, openFileInTab]);

	// info 打开文件目标决策响应（workspace:openFileTarget）
	type OpenFileTargetResp = {
		ok?: boolean;
		action?: 'current' | 'focused' | 'created';
		relPath?: string;
		error?: string;
	};

	const fileMenuOpenFile = useCallback(async () => {
		if (!shell || !workspace) {
			// info 无工作区时选择文件无从谈起：引导先打开工作区（与打开文件夹同等的可见反馈）
			setWorkspacePickerOpen(true);
			return;
		}
		const r = (await shell.invoke('fs:pickOpenFile')) as {
			ok?: boolean;
			canceled?: boolean;
			relPath?: string;
			within?: boolean;
			absPath?: string;
		};
		if (r?.ok && r.relPath) {
			// info editor surface 跨项目语义：within=false 时走主进程归属决策
			// info（current=换算相对路径本窗口打开 / focused=已聚焦持有窗口并推送 / created=已新开承载窗口）
			if (isEditorLayout && r.within === false && r.absPath) {
				const target = (await shell.invoke('workspace:openFileTarget', r.absPath)) as OpenFileTargetResp;
				if (target?.ok && target.action === 'current' && target.relPath) {
					await openFileInTab(target.relPath);
					return;
				}
				if (target?.ok) {
					return;
				}
				const guardMessage = workspaceGuardErrorMessage(target?.error, t);
				if (guardMessage) {
					message.error(guardMessage);
					return;
				}
				// info 决策失败（单窗降级等）：回退应用内工作区选择器给出可见反馈
				setWorkspacePickerOpen(true);
				return;
			}
			await openFileInTab(r.relPath);
			return;
		}
		// info 非 用户取消 的失败不再静默：回退打开工作区选择器给出可见反馈（选择器自带错误提示）
		if (r?.canceled !== true) {
			setWorkspacePickerOpen(true);
		}
	}, [shell, workspace, isEditorLayout, openFileInTab, setWorkspacePickerOpen, t]);

	const fileMenuOpenFolder = useCallback(async () => {
		if (!shell) {
			setWorkspacePickerOpen(true);
			return;
		}
		// info editor surface 独立语义：纯选目录（无挂载副作用）→ 主进程目标决策
		// info（current=同根 no-op / focus=已聚焦持有 editor 窗口 / open=新开 editor 窗口承载）
		if (isEditorLayout) {
			const picked = (await shell.invoke('workspace:pickDirectory')) as {
				ok?: boolean;
				canceled?: boolean;
				path?: string;
			};
			if (!picked?.ok || !picked.path) {
				if (picked?.canceled !== true) {
					setWorkspacePickerOpen(true);
				}
				return;
			}
			const decision = (await shell.invoke('workspace:openWorkspaceTarget', picked.path)) as {
				ok?: boolean;
				action?: 'current' | 'focus' | 'open';
				error?: string;
			};
			// info open 分支始终新开 editor 窗口承载所选目录（create=true 保证种子必达，不被复用聚焦丢弃）：
			// info 文件菜单「打开文件夹」不占用当前窗口工作区
			if (decision?.ok && decision.action === 'open') {
				await shell.invoke('app:newEditorWindow', { projectPath: picked.path, create: true });
			}
			if (decision?.ok === false) {
				// info 工作区根被守卫拒绝（数据/安装目录）：给出原因并回到选择器重选
				const guardMessage = workspaceGuardErrorMessage(decision.error, t);
				if (guardMessage) {
					message.error(guardMessage);
				} else {
					setWorkspacePickerOpen(true);
				}
			}
			return;
		}
		const r = (await shell.invoke('workspace:pickFolder')) as {
			ok?: boolean;
			canceled?: boolean;
			path?: string;
			error?: string;
		};
		if (r?.ok && r.path) {
			await applyWorkspacePath(r.path);
			return;
		}
		// info 非 用户取消 的失败不再静默：回退打开应用内工作区选择器（可见反馈 + 可重试）
		if (r?.canceled !== true) {
			const guardMessage = workspaceGuardErrorMessage(r?.error, t);
			if (guardMessage) {
				message.error(guardMessage);
			}
			setWorkspacePickerOpen(true);
		}
	}, [shell, isEditorLayout, applyWorkspacePath, setWorkspacePickerOpen, t]);

	const fileMenuSaveAs = useCallback(async () => {
		if (!shell || !workspace) {
			return;
		}
		// info 只读 tab（Git 错误虚拟文档等）无另存为语义：不写盘、不改 tab 身份
		if (activeTabReadonly) {
			return;
		}
		// info 媒体预览无文本缓冲：另存为会写空内容，直接拦截
		if (activeTabMediaPreview) {
			return;
		}
		const defaultName = filePath.trim()
			? (filePath.trim().split(/[/\\]/).pop() ?? 'Untitled.txt')
			: 'Untitled.txt';
		const r = (await shell.invoke('fs:pickSaveFile', {
			defaultName,
			title: t('app.fileMenu.saveAsDialogTitle'),
		})) as { ok?: boolean; relPath?: string };
		if (!r?.ok || !r.relPath) {
			return;
		}
		const savedRel = r.relPath;
		// info 另存为继承源缓冲的编码/行尾：避免非 UTF-8 文本被重编码、CRLF 文件被改成 LF
		/** 源 tab 登记的磁盘元信息（无登记时交由主进程嗅探编码、不改写行尾） */
		const sourceMeta = activeTabId ? getEditorDiskMeta(activeTabId) : undefined;
		const saveAsOptions = sourceMeta ? { lineEndings: sourceMeta.lineEndings } : {};
		const writeResp = (await shell.invoke('fs:writeFile', savedRel, editorValue, sourceMeta?.encoding ?? '', saveAsOptions)) as WriteFileResponse;
		const newTid = tabIdFromPath(savedRel);
		if (writeResp?.ok !== false) {
			// info 另存为成功后登记新 tab 的基线与元信息，后续保存/对账按同一口径
			setEditorDiskBaseline(newTid, editorValue);
			setEditorDiskMeta(newTid, {
				encoding: writeResp?.encoding ?? sourceMeta?.encoding ?? 'utf8',
				lineEndings: (writeResp?.lineEndings ?? sourceMeta?.lineEndings ?? 'none') as EditorLineEnding,
				size: typeof writeResp?.size === 'number' ? writeResp.size : 0,
				mtimeMs: typeof writeResp?.mtimeMs === 'number' ? writeResp.mtimeMs : 0,
			});
		}
		const mdViewSaveAs = initialMarkdownViewForTab(savedRel);
		setOpenTabs((prev) => {
			const idx = activeTabId
				? prev.findIndex((t2) => t2.id === activeTabId)
				: filePath.trim()
					? prev.findIndex((t2) => t2.filePath === filePath.trim())
					: -1;
			if (idx >= 0) {
				const next = [...prev];
				next[idx] = {
					id: newTid,
					filePath: savedRel,
					dirty: false,
					...(mdViewSaveAs != null ? { markdownView: mdViewSaveAs } : {}),
				};
				return next;
			}
			return [
				...prev,
				{
					id: newTid,
					filePath: savedRel,
					dirty: false,
					...(mdViewSaveAs != null ? { markdownView: mdViewSaveAs } : {}),
				},
			];
		});
		setActiveTabId(newTid);
		setFilePath(savedRel);
		setSaveToastKey((k) => k + 1);
		setSaveToastVisible(true);
		setTimeout(() => setSaveToastVisible(false), 1900);
		await refreshGit();
	}, [
		shell,
		workspace,
		filePath,
		editorValue,
		activeTabId,
		activeTabReadonly,
		activeTabMediaPreview,
		t,
		refreshGit,
		setOpenTabs,
		setActiveTabId,
		setFilePath,
		setSaveToastKey,
		setSaveToastVisible,
	]);

	const fileMenuRevertFile = useCallback(async () => {
		if (!shell || !filePath.trim()) {
			return;
		}
		// info 只读 tab 无磁盘来源：还原语义不存在（也不得触发 fs:readFile）
		if (activeTabReadonly) {
			return;
		}
		// info 媒体预览无文本缓冲：还原语义由预览面板刷新承担
		if (activeTabMediaPreview) {
			return;
		}
		try {
			// info 还原按活动 tab 的归属根读盘（参考项目/外部文件走各自通道，缺省即主项目）
			const r = (await shell.invoke('fs:readFile', filePath.trim(), { rootKey: activeRootKey })) as ReadFileDiskFields;
			if (r?.ok && r.content !== undefined) {
				setEditorValue(r.content);
				// info 还原后刷新磁盘基线与元信息（下次保存/对账按最新磁盘状态短路）
				/** 还原元信息键（与打开链路同口径） */
				const diskKey = editorDiskMetaKey(filePath.trim(), activeRootKey);
				setEditorDiskBaseline(diskKey, r.content);
				setEditorDiskMeta(diskKey, diskMetaFromRead(r));
				// info 还原落模型：分组布局共享模型强制同步为磁盘内容（丢弃未保存修改）
				writeGroupModel?.(filePath.trim(), activeRootKey, r.content, { force: true });
				const p = filePath.trim();
				// info 还原为磁盘内容：同步清 dirty 与 draft，保持「非 dirty 即无 draft」不变式
				setOpenTabs((prev) =>
					prev.map((tab) => (tab.filePath === p ? { ...tab, dirty: false, draft: undefined } : tab))
				);
			}
		} catch {
			/* ignore */
		}
	}, [shell, filePath, activeRootKey, activeTabReadonly, activeTabMediaPreview, setEditorValue, setOpenTabs, writeGroupModel]);

	const fileMenuCloseEditor = useCallback(() => {
		if (activeTabId) {
			// info 文件菜单关闭编辑器：从活动组移除（组感知，避免误删其他组同文件引用）
			onCloseTab(activeTabId, editorGroups?.activeGroupId);
		}
	}, [activeTabId, onCloseTab, editorGroups]);

	const fileMenuNewWindow = useCallback(async () => {
		if (!shell) {
			return;
		}
		await shell.invoke('app:newWindow');
	}, [shell]);

	const fileMenuNewEditorWindow = useCallback(async () => {
		if (!shell) {
			return;
		}
		await shell.invoke('app:newEditorWindow');
	}, [shell]);

	const fileMenuQuit = useCallback(async () => {
		if (shell) {
			await shell.invoke('app:quit');
		} else {
			window.close();
		}
	}, [shell]);

	const closeEditorTerminalSession = useCallback(
		(id: string) => {
			void shell?.invoke('term:sessionKill', id);
			setEditorTerminalSessions((prev) => {
				const next = prev.filter((s) => s.id !== id);
				if (next.length === 0) {
					setEditorTerminalVisible(false);
				}
				return next;
			});
		},
		[shell, setEditorTerminalSessions, setEditorTerminalVisible]
	);

	const spawnEditorTerminal = useCallback(() => {
		setEditorTerminalVisible(true);
		setTerminalMenuOpen(false);
		void appendEditorTerminal();
	}, [appendEditorTerminal, setEditorTerminalVisible, setTerminalMenuOpen]);

	return {
		setEditorInlineDiffState,
		resolveEditorInlineDiff,
		loadFileIntoEditor,
		onLoadFile,
		onSaveFile,
		saveInProgress,
		openFileInTab,
		openVirtualDocInTab,
		activeTabReadonly,
		onCloseTab,
		reopenClosedEditor,
		clearRecentlyClosedEditors,
		onSelectTab,
		closeDirtyConfirmOpen: closeDirtyConfirm.pendingCloseTabId !== null,
		closeDirtyFileName: closeDirtyConfirm.closeDirtyFileName,
		cancelCloseDirty,
		discardAndCloseDirty,
		saveAndCloseDirty,
		appendEditorTerminal,
		closeEditorTerminalPanel,
		closeWorkspaceFolder,
		fileMenuNewFile,
		fileMenuOpenFile,
		fileMenuOpenFolder,
		fileMenuSaveAs,
		fileMenuRevertFile,
		fileMenuCloseEditor,
		fileMenuNewWindow,
		fileMenuNewEditorWindow,
		fileMenuQuit,
		closeEditorTerminalSession,
		spawnEditorTerminal,
	};
}
