import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useAppShellGitActions, useAppShellGitFiles, useAppShellGitMeta } from '../shell/appShellContexts';
import { ExplorerTree } from '../../explorer/ExplorerTree';
import type { EditorTab } from '../editor/EditorTabBar';
import type { EditorSettings } from '../editor/EditorSettingsPanel';
import type { ExplorerRevealTarget } from '../../explorer/explorerRevealTarget';
import type { WorkspaceExplorerActions, WorkspaceExplorerHandle, ExplorerClipboardState } from '../../explorer/types';
import type { WorkspaceExplorerActionDeps } from '../../hooks/useWorkspaceExplorerActions';
import { buildWorkspaceExplorerActions } from '../../hooks/useWorkspaceExplorerActions';
import { explorerViewSettingsFromEditorSettings } from '../../explorer/explorerSettings';
import { isRowDirtyByOpenTabs, type ExplorerPolicyRow } from '../../explorer/explorerRowPolicy';
import { isReadonlyByGlobs } from '../../explorer/explorerReadonly';
import { normalizeRel } from '../../explorer/pathUtils';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../utils/workspaceFolders';
import { folderAbsPathOf } from './editorExplorerSidebarUtils';

/** shell 句柄（非空别名） */
type Shell = NonNullable<Window['yunaShell']>;

/** 资源管理器合并树挂载 props（多根单树 + 视图设置 + 行策略） */
interface EditorWorkspaceExplorerGateProps {
	shell: Shell;
	workspace: string;
	/** 编辑器激活文件的联动定位目标（autoReveal 开 + 命中已知可达根才有值；null 表示不联动） */
	editorSidebarRevealTarget: ExplorerRevealTarget | null;
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	/** 参考项目动作桥依赖（按 rootKey 现场构造，多根合并树每根一组） */
	referenceActionDeps: WorkspaceExplorerActionDeps;
	/** 多根 folder 列表（首个=主项目，其后参考项目；合并单树顶级节点序列） */
	folders: YunaFolder[];
	referencePathStatus: Record<string, Record<string, { xy: string; label: string }>>;
	onExplorerOpenFile: (rel: string, revealLine?: number, revealEndLine?: number, opts?: { pinned?: boolean; forcePinned?: boolean }) => void;
	onExplorerReferenceOpenFile: (rel: string, rootKey: string, opts?: { pinned?: boolean }) => void;
	treeRef: React.Ref<WorkspaceExplorerHandle>;
	clipboard: ExplorerClipboardState;
	setClipboard: (c: ExplorerClipboardState) => void;
	onFindInFolder: (dirRel: string, rootKey?: string) => void;
	onRemoveReferenceFolder: (rootKey: string) => Promise<boolean>;
	/** 编辑器设置（资源管理器视图配置来源） */
	editorSettings?: EditorSettings;
	/** 打开标签（files.exclude 豁免：已打开文件及其父目录保持可见） */
	openTabs: EditorTab[];
	/** 参考项目重排（多根资源管理器根行拖拽） */
	onReorderReferenceFolders: (orderedRootKeys: string[]) => Promise<unknown>;
	/** 参考根是否可编辑（false 时参考根展示只读锁；undefined 未接线不置锁） */
	referenceRootsEditable?: boolean;
	/** 错误提示通道（粘贴部分失败汇总） */
	notifyError?: (msg: string) => void;
	/** 导入目标只读判定（系统剪贴板导入门禁；缺省按非只读处理） */
	isReadonlyRel?: (rootKey: string, rel: string) => boolean;
	/** 删除确认「不再询问」写回（关闭 explorer.confirmDelete） */
	onDontAskDelete: () => void;
	/** Enter 打开文件后请求编辑器获得焦点 */
	focusEditor: () => void;
}

/** 仅订阅 Git Files，使资源管理器装饰与左侧栏其它区（search/git tab）在 fullStatus 时解耦 */
export const EditorWorkspaceExplorerGate = memo(function EditorWorkspaceExplorerGate({
	shell,
	workspace,
	editorSidebarRevealTarget,
	workspaceExplorerActions,
	referenceActionDeps,
	folders,
	referencePathStatus,
	onExplorerOpenFile,
	onExplorerReferenceOpenFile,
	treeRef,
	clipboard,
	setClipboard,
	onFindInFolder,
	onRemoveReferenceFolder,
	editorSettings,
	openTabs,
	onReorderReferenceFolders,
	referenceRootsEditable,
	notifyError,
	isReadonlyRel,
	onDontAskDelete,
	focusEditor,
}: EditorWorkspaceExplorerGateProps) {
	const { gitPathStatus } = useAppShellGitFiles();
	const { treeEpoch, treeDirRefresh } = useAppShellGitMeta();
	// info 定向刷新信号本地转存：explorer 消费完成后经 refreshTreeDirs([]) 真置空全局信号（回 null），防同目标重复重拉
	const { refreshTreeDirs } = useAppShellGitActions();
	const [dirRefresh, setDirRefresh] = useState<typeof treeDirRefresh>(null);
	useEffect(() => {
		// info 仅转存非空 targets 信号：空信号（置空语义）不接力，杜绝「转存→置空→再转存」回环
		if (treeDirRefresh && treeDirRefresh.targets.length > 0) {
			setDirRefresh(treeDirRefresh);
		}
	}, [treeDirRefresh]);
	/** 消费完成：置空全局信号并清本地转存（同目标不再重复重拉） */
	const handleDirRefreshConsumed = useCallback(() => {
		refreshTreeDirs([]);
		setDirRefresh(null);
	}, [refreshTreeDirs]);
	/** 资源管理器视图设置（compactFolders/openMode/expandMode 等） */
	const explorerViewSettings = useMemo(
		() => explorerViewSettingsFromEditorSettings(editorSettings),
		[editorSettings],
	);
	/** 打开文件按根归集（files.exclude 祖先豁免） */
	const visibleRelsByRoot = useMemo(() => {
		const map: Record<string, string[]> = {};
		for (const tab of openTabs) {
			const rel = normalizeRel(tab.filePath.trim());
			if (!rel) {
				continue;
			}
			const key = tab.rootKey ?? MAIN_ROOT_KEY;
			(map[key] ??= []).push(rel);
		}
		return map;
	}, [openTabs]);
	/** 只读 glob 配置（files.readonlyInclude / readonlyExclude 设置映射） */
	const readonlyGlobs = useMemo(
		() => ({ include: explorerViewSettings.readonlyInclude, exclude: explorerViewSettings.readonlyExclude }),
		[explorerViewSettings.readonlyInclude, explorerViewSettings.readonlyExclude],
	);
	/** 行级只读判定：直接调用共享只读判定（根级只读由树内规则叠加） */
	const isExplorerRowReadonly = useCallback(
		(row: ExplorerPolicyRow) => isReadonlyByGlobs(row.node.rel, row.node.kind === 'dir', readonlyGlobs),
		[readonlyGlobs],
	);
	/** 行级未保存判定：同根下文件自身或目录后代存在脏标签 */
	const isExplorerRowDirty = useCallback(
		(row: ExplorerPolicyRow) => isRowDirtyByOpenTabs(row, openTabs),
		[openTabs],
	);
	/** 可重排根键（仅参考根；主根恒置首） */
	const reorderableRootKeys = useMemo(
		() => folders.filter((f) => f.kind === 'reference').map((f) => f.rootKey),
		[folders]
	);
	/** 根行拖拽重排：按目标前后位置重写参考根顺序（返回 Promise 供树确认弹窗展示执行期 loading） */
	const handleReorderRoots = useCallback(
		(sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => {
			if (sourceRootKey === targetRootKey) {
				return Promise.resolve();
			}
			const refs = reorderableRootKeys.filter((key) => key !== sourceRootKey);
			const targetIdx = refs.indexOf(targetRootKey);
			if (targetIdx < 0) {
				return Promise.resolve();
			}
			refs.splice(position === 'after' ? targetIdx + 1 : targetIdx, 0, sourceRootKey);
			return onReorderReferenceFolders(refs);
		},
		[reorderableRootKeys, onReorderReferenceFolders]
	);
	// 根行展示名：取目录名（与 VS Code 多根顶层 folder 行一致，不显示完整路径）
	const rootLabel = useMemo(() => {
		const trimmed = workspace.replace(/[\\/]+$/, '');
		return trimmed.split(/[\\/]/).pop() ?? trimmed;
	}, [workspace]);
	/** 多根根清单（主项目置首，参考项目按序跟随；exists=false 渲染灰态根行） */
	const roots = useMemo(
		() => [
			{ rootKey: MAIN_ROOT_KEY, label: rootLabel, exists: folders.some((f) => f.kind === 'main' && f.exists !== false) },
			...folders.filter((f) => f.kind === 'reference').map((f) => ({ rootKey: f.rootKey, label: f.name, exists: f.exists !== false })),
		],
		[folders, rootLabel],
	);
	/** 按根的 git 状态映射（主根全量状态；参考根各自的只读徽标状态） */
	const pathStatusByRoot = useMemo(() => {
		const map: Record<string, Record<string, { xy: string; label: string }>> = { [MAIN_ROOT_KEY]: gitPathStatus };
		folders.forEach((f) => {
			if (f.kind === 'reference') {
				map[f.rootKey] = referencePathStatus[f.rootKey] ?? {};
			}
		});
		return map;
	}, [folders, gitPathStatus, referencePathStatus]);
	/** 按根的动作桥（参考根现场构造；主根用父层动作桥） */
	const actionsByRoot = useMemo(() => {
		const map: Record<string, WorkspaceExplorerActions | null> = { [MAIN_ROOT_KEY]: workspaceExplorerActions };
		folders.forEach((f) => {
			if (f.kind === 'reference' && f.exists !== false) {
				map[f.rootKey] = buildWorkspaceExplorerActions({ ...referenceActionDeps, rootKey: f.rootKey });
			}
		});
		return map;
	}, [folders, referenceActionDeps, workspaceExplorerActions]);
	/** 按根键映射绝对路径（树拖出 uri-list 构造：行相对路径拼所属根绝对路径；未知根返回 null） */
	const resolveAbsPath = useCallback(
		(rootKey: string, relPath: string) => folderAbsPathOf(folders, rootKey, relPath),
		[folders],
	);
	/** 取消剪切态：直接清空共享剪贴板（Esc 取消剪切的上层入口） */
	const handleCancelCut = useCallback(() => setClipboard(null), [setClipboard]);
	return (
		<ExplorerTree
			key={workspace}
			ref={treeRef}
			shell={shell}
			roots={roots}
			pathStatus={gitPathStatus}
			pathStatusByRoot={pathStatusByRoot}
			// info 联动定位：命中已知可达根时下发 rel + 归属根键（多根树按根定位到对应子树），未命中传空不定位
			selectedRel={editorSidebarRevealTarget?.rel ?? ''}
			selectedRootKey={editorSidebarRevealTarget?.rootKey}
			fsEpoch={treeEpoch}
			dirRefresh={dirRefresh}
			onDirRefreshConsumed={handleDirRefreshConsumed}
			onOpenFile={(rel, rootKey, opts) => {
				if (rootKey && rootKey !== MAIN_ROOT_KEY) {
					onExplorerReferenceOpenFile(rel, rootKey, opts);
				} else {
					onExplorerOpenFile(rel, undefined, undefined, opts ? { ...opts, forcePinned: opts.pinned === true } : undefined);
				}
			}}
			explorerActions={workspaceExplorerActions}
			actionsByRoot={actionsByRoot}
			onRemoveRoot={onRemoveReferenceFolder}
			clipboard={clipboard}
			setClipboard={setClipboard}
			onCancelCut={handleCancelCut}
			onFindInFolder={onFindInFolder}
			settings={explorerViewSettings}
			revealFocusNoScroll={editorSettings?.explorerAutoReveal === 'focusNoScroll'}
			visibleRelsByRoot={visibleRelsByRoot}
			onReorderRoots={handleReorderRoots}
			reorderableRootKeys={reorderableRootKeys}
			resolveAbsPath={resolveAbsPath}
			// info 展开/折叠状态按工作区隔离持久化（缺省 null 时不落盘）
			persistKey={workspace ?? undefined}
			referenceRootsEditable={referenceRootsEditable}
			notifyError={notifyError}
			isReadonlyRow={isExplorerRowReadonly}
			isReadonlyRel={isReadonlyRel}
			isRowDirty={isExplorerRowDirty}
			onDontAskDelete={onDontAskDelete}
			focusEditor={focusEditor}
		/>
	);
});
