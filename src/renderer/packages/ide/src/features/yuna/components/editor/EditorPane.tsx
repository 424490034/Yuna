/**
 * EditorPane：单实例编辑器内容面板（面包屑工具行 + Monaco/Diff/Markdown 预览 + LSP 桥）。
 * 从 EditorMainPanel 的文件内容分支整体迁移；按 (groupId, tabId) 存取视图态。
 */

import '../../utils/monacoSetup';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import { memo, useCallback, useEffect, useRef } from 'react';
import { EditorFileBreadcrumb } from './EditorFileBreadcrumb';
import { ChatMarkdown } from '../panel/ChatMarkdown';
import { Editor, DiffEditor } from '@monaco-editor/react';
import {
	editorSettingsToMonacoOptions,
	type EditorSettings,
} from './EditorSettingsPanel';
import { saveShortcutLabel } from '../common/quickOpenPalette';
import { languageFromFilePath } from '../common/fileTypeIcons';
import { isMarkdownEditorPath } from '../../utils/editorMarkdownView';
import type { EditorInlineDiffState } from '../../hooks/useEditorTabs';
import { IconRefresh } from '../common/icons';
import { VoidSelect } from '../common/VoidSelect';
import type { MarkdownTabView } from './EditorTabBar';
import { takeEditorViewState, saveEditorViewState } from '../../utils/monacoModelRegistry';
import { registerDiffEditorInstance, unregisterDiffEditorInstance } from './diffEditorRegistry';
import { attachCtrlClickJump, refreshDiagnostics, registerLspBridge } from './lspBridge';
import type { YunaFolder } from '../../utils/workspaceFolders';
import type { ModelPickerItem } from '../menus/ModelPickerDropdown';
import type { TFunction } from '../../i18n';

/** EditorPane props：EditorMainPanel 文件分支的子集 + groupId */
export type EditorPaneProps = {
	t: TFunction;
	/** 所属活动组 id（视图态存取键） */
	groupId: string;
	/** 组内活动 tab id（视图态存取键） */
	activeTabId: string | null;
	filePath: string;
	markdownPaneMode: MarkdownTabView | null;
	setMarkdownPaneMode: (mode: MarkdownTabView) => void;
	onLoadFile: () => void;
	onSaveFile: () => void;
	/** 保存请求进行中：保存按钮置灰并显示旋转指示，防重复提交 */
	saveInProgress: boolean;
	showPlanFileEditorChrome: boolean;
	editorPlanFileIsBuilt: boolean;
	onExecutePlanFromEditor: (modelId: string) => void;
	markdownPreviewContent: string;
	activeEditorInlineDiff: EditorInlineDiffState | null;
	monacoChromeTheme: string;
	monacoOriginalDocumentPath: string;
	monacoDocumentPath: string;
	/** 缓冲初值：undefined 表示共享模型已存在，内容由模型自持不推送（避免空串清空模型） */
	editorValue?: string;
	onEditorValueChange: (value: string) => void;
	onMonacoMount: (
		editor: MonacoEditorNS.IStandaloneCodeEditor,
		monaco: typeof import('monaco-editor')
	) => void;
	onMonacoDiffMount: (
		diffEditor: MonacoEditorNS.IStandaloneDiffEditor,
		monaco: typeof import('monaco-editor')
	) => void;
	editorSettings: EditorSettings;
	modelPickerItems: ModelPickerItem[];
	editorPlanBuildModelId: string;
	setEditorPlanBuildModelId: (value: string) => void;
	awaitingReply: boolean;
	workspaceRoot: string | null;
	/** 多根 folder 列表（LSP 桥参考项目文件归属解析） */
	folders?: YunaFolder[];
	/** 当前 tab 归属 rootKey（参考项目文件诊断/LSP 查询按其归属根发起） */
	tabRootKey?: string;
	/** 跨文件导航回调（import/definition 跳转）：rootKey 为跳转目标归属（参考项目文件打开其所在根） */
	onOpenFileAtLocation?: (relPath: string, line: number, rootKey?: string) => void;
	/** 非焦点组锁定：编辑器只读（各组常驻面板架构下，点击组激活后解锁） */
	editorLocked?: boolean;
	/** 是否渲染工具栏行（当前架构所有组常驻渲染以稳定行高，非焦点组动作按钮经 editorLocked 禁用） */
	showToolbar?: boolean;
	/** LSP 桥取编辑器策略（多面板常驻时路由到焦点编辑器；缺省用本面板实例） */
	lspGetEditor?: () => MonacoEditorNS.IStandaloneCodeEditor | null;
	/** 编辑器顶部痕迹导航（面包屑）显示开关 */
	breadcrumbsEnabled?: boolean;
	/** diff 变更有无上报（驱动标题栏上一处/下一处更改禁用态；仅 diff 模式回调） */
	onDiffHasChanges?: (groupId: string, has: boolean) => void;
};

/** 编辑器内容面板（活动组 portal 挂载） */
export const EditorPane = memo(function EditorPane({
	t,
	groupId,
	activeTabId,
	filePath,
	markdownPaneMode,
	setMarkdownPaneMode,
	onLoadFile,
	onSaveFile,
	saveInProgress,
	showPlanFileEditorChrome,
	editorPlanFileIsBuilt,
	onExecutePlanFromEditor,
	markdownPreviewContent,
	activeEditorInlineDiff,
	monacoChromeTheme,
	monacoOriginalDocumentPath,
	monacoDocumentPath,
	editorValue,
	onEditorValueChange,
	onMonacoMount,
	onMonacoDiffMount,
	editorSettings,
	modelPickerItems,
	editorPlanBuildModelId,
	setEditorPlanBuildModelId,
	awaitingReply,
	workspaceRoot,
	folders,
	tabRootKey,
	onOpenFileAtLocation,
	editorLocked = false,
	showToolbar = true,
	lspGetEditor,
	breadcrumbsEnabled = true,
	onDiffHasChanges,
}: EditorPaneProps) {
	// 当前文件是否为 markdown（markdownPaneMode 仅对 .md/.mdx 文件非空）
	const isMarkdownFile = isMarkdownEditorPath(filePath);
	// info 预览窗格保持只读；源码模式与普通文件可编辑
	const editorReadOnly = isMarkdownFile && markdownPaneMode === 'preview';
	// Monaco 编辑器实例引用（LSP 桥与视图态存取共用）
	const editorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
	// diff 编辑器实例引用（标题栏 diff 导航动作经注册表路由）
	const diffEditorRef = useRef<MonacoEditorNS.IStandaloneDiffEditor | null>(null);
	// diff 订阅句柄（实例替换/卸载时释放）
	const diffSubRef = useRef<{ dispose: () => void } | null>(null);
	/** folders 实时引用：LSP 桥注册闭包经此读取最新多根列表（挂载早于 folders 异步到达） */
	const foldersRef = useRef<YunaFolder[]>(folders);
	foldersRef.current = folders;
	/** workspaceRoot 实时引用：LSP 桥注册闭包经此读取最新主根 */
	const workspaceRootRef = useRef<string>(workspaceRoot);
	workspaceRootRef.current = workspaceRoot;
	/** 跳转打开回调实时引用：LSP 桥注册闭包经此调用最新回调（避免冻结旧闭包） */
	const onOpenFileAtLocationRef = useRef(onOpenFileAtLocation);
	onOpenFileAtLocationRef.current = onOpenFileAtLocation;
	// Monaco 命名空间引用（挂载回调第二参数）
	const monacoNsRef = useRef<typeof import('monaco-editor') | null>(null);
	// 视图态恢复跳过标记（首次挂载不恢复旧态）
	const restoreDoneRef = useRef(false);

	/** 保存当前视图态（切组/切页前快照滚动与光标） */
	const persistViewState = useCallback(() => {
		const ed = editorRef.current;
		if (ed && groupId && activeTabId) {
			saveEditorViewState(groupId, activeTabId, ed.saveViewState());
		}
	}, [groupId, activeTabId]);

	// info 常驻面板：切组/切页时面板不卸载，渲染期检测 (组，页) 变化，
	// info 先用旧实例按旧键保存上一页视图态，再重置恢复标记让新页挂载时恢复
	const lastViewTabRef = useRef<{ groupId: string; tabId: string | null } | null>(null);
	const prevViewTab = lastViewTabRef.current;
	if (prevViewTab && (prevViewTab.groupId !== groupId || prevViewTab.tabId !== activeTabId)) {
		const ed = editorRef.current;
		if (ed && prevViewTab.groupId && prevViewTab.tabId) {
			saveEditorViewState(prevViewTab.groupId, prevViewTab.tabId, ed.saveViewState());
		}
		restoreDoneRef.current = false;
	}
	lastViewTabRef.current = { groupId, tabId: activeTabId };

	// 切组/切页/卸载前保存视图态
	useEffect(() => {
		return () => {
			persistViewState();
		};
	}, [persistViewState]);

	// 包装编辑器挂载：登记引用 + 注册 LSP 桥 + 恢复该组该页视图态
	const handleMonacoMount = useCallback(
		(ed: MonacoEditorNS.IStandaloneCodeEditor, monacoNs: typeof import('monaco-editor')) => {
			editorRef.current = ed;
			monacoNsRef.current = monacoNs;
			const shellApi = window.yunaShell;
			if (shellApi) {
				registerLspBridge({
					shell: shellApi,
					monaco: monacoNs,
					// info 多面板常驻：LSP 动作路由到焦点编辑器（缺省用本面板实例）
					getEditor: lspGetEditor ?? (() => editorRef.current),
					// info 经 ref 读实时值：注册早于 folders/workspace 回填，且避免冻结旧回调闭包
					getWorkspaceRoot: () => workspaceRootRef.current ?? '',
					getFolders: () => foldersRef.current ?? [],
					onOpenLocation: (rel, line, rootKey) => onOpenFileAtLocationRef.current?.(rel, line, rootKey),
				});
			}
			if (!restoreDoneRef.current && groupId && activeTabId) {
				const saved = takeEditorViewState(groupId, activeTabId);
				if (saved) {
					ed.restoreViewState(saved as Parameters<MonacoEditorNS.IStandaloneCodeEditor['restoreViewState']>[0]);
				}
					restoreDoneRef.current = true;
			}
			// info Ctrl+Click 直通跳转：monaco Action 打开链路对未打开文件静默失败，由 lspBridge 桥接到工作区 tab
			attachCtrlClickJump(ed, monacoNs);
			onMonacoMount(ed, monacoNs);
		},
		[onMonacoMount, groupId, activeTabId, lspGetEditor]
	);

	// info 卸载仅清理本面板实例引用：LSP 桥为模块级会话单例（provider 全局路由焦点编辑器），
	// info 任一面板卸载不得拆除全局桥（否则存活面板 hover/跳转全部失效）
	useEffect(
		() => () => {
			editorRef.current = null;
			monacoNsRef.current = null;
		},
		[]
	);

	/** 上报 diff 变更有无（驱动标题栏导航按钮禁用态） */
	const reportDiffHasChanges = useCallback(
		(has: boolean) => {
			onDiffHasChanges?.(groupId, has);
		},
		[groupId, onDiffHasChanges]
	);

	/** 计算当前 diff 是否存在变更并上报 */
	const syncDiffHasChanges = useCallback(() => {
		const de = diffEditorRef.current;
		if (!de) return;
		reportDiffHasChanges((de.getLineChanges()?.length ?? 0) > 0);
	}, [reportDiffHasChanges]);

	// 包装 diff 编辑器挂载：登记实例注册表 + 订阅变更计算事件 + 透传上层回调
	const handleMonacoDiffMount = useCallback(
		(diffEditor: MonacoEditorNS.IStandaloneDiffEditor, monacoNs: typeof import('monaco-editor')) => {
			// 旧订阅与旧注册先清理（实例重挂场景）
			diffSubRef.current?.dispose();
			diffSubRef.current = null;
			diffEditorRef.current = diffEditor;
			if (groupId) {
				registerDiffEditorInstance(groupId, diffEditor);
			}
			// info diff 计算异步完成：初始上报 false，onDidUpdateDiff 到达后再刷新
			reportDiffHasChanges(false);
			diffSubRef.current = diffEditor.onDidUpdateDiff(() => {
				syncDiffHasChanges();
			});
			onMonacoDiffMount(diffEditor, monacoNs);
		},
		[onMonacoDiffMount, groupId, reportDiffHasChanges, syncDiffHasChanges]
	);

	// diff 关闭（切换到普通编辑器）：注销实例并复位变更态
	const diffActive = activeEditorInlineDiff != null;
	useEffect(() => {
		if (diffActive) {
			return undefined;
		}
		if (groupId) {
			unregisterDiffEditorInstance(groupId);
		}
		diffEditorRef.current = null;
		diffSubRef.current?.dispose();
		diffSubRef.current = null;
		reportDiffHasChanges(false);
		return undefined;
	}, [diffActive, groupId, reportDiffHasChanges]);

	// 面板卸载：清理 diff 实例注册与订阅
	useEffect(
		() => () => {
			if (groupId) {
				unregisterDiffEditorInstance(groupId);
			}
			diffSubRef.current?.dispose();
			diffSubRef.current = null;
			diffEditorRef.current = null;
		},
		[groupId]
	);

	// 面包屑行：痕迹导航关闭时仅隐藏面包屑本体（动作按钮行保留）
	const breadcrumbNode = breadcrumbsEnabled ? <EditorFileBreadcrumb filePath={filePath} /> : null;

	// 文件路径或内容变更后防抖刷新主进程 LSP 诊断（RPC 失败静默降级保留内置诊断）
	useEffect(() => {
		const fp = filePath.trim();
		const shellApi = window.yunaShell;
		const monacoNs = monacoNsRef.current;
		if (!fp || !shellApi || !monacoNs) {
			return undefined;
		}
		const timer = window.setTimeout(() => {
			void refreshDiagnostics(shellApi, monacoNs, editorRef.current, fp, tabRootKey);
		}, 600);
		return () => {
			window.clearTimeout(timer);
		};
	}, [filePath, editorValue, workspaceRoot, tabRootKey]);

	return (
		<>
			{showToolbar ? (
			<div className="ref-editor-bc-toolbar-row">
				<div className="ref-editor-bc-toolbar-inner">
					{breadcrumbNode}
					<div className="ref-editor-bc-actions">
						{markdownPaneMode != null ? (
							<div className="ref-editor-md-mode-toggle" role="group" aria-label={t('app.editorMarkdownModeAria')}>
								<button
									type="button"
									className={`ref-editor-md-mode-btn ${markdownPaneMode === 'source' ? 'is-active' : ''}`}
									onClick={() => setMarkdownPaneMode('source')}
								>
									{t('app.editorMarkdownSource')}
								</button>
								<button
									type="button"
									className={`ref-editor-md-mode-btn ${markdownPaneMode === 'preview' ? 'is-active' : ''}`}
									onClick={() => setMarkdownPaneMode('preview')}
								>
									{t('app.editorMarkdownPreview')}
								</button>
							</div>
						) : null}
						{/* 刷新按钮：非焦点组锁定（onLoadFile 走全局单值链路，避免刷新到焦点组文件） */}
						<button
							type="button"
							className="ref-icon-tile"
							aria-label={t('app.reloadFileAria')}
							disabled={editorLocked}
							onClick={onLoadFile}
						>
							<IconRefresh />
						</button>
						<button
							type="button"
							className={`ref-editor-save${saveInProgress ? ' is-saving' : ''}`}
							disabled={editorReadOnly || editorLocked || saveInProgress}
							aria-busy={saveInProgress}
							title={editorReadOnly || editorLocked ? t('app.editorReadOnlySaveHint') : saveShortcutLabel()}
							onClick={onSaveFile}
						>
							{t('common.save')}
						</button>
						{showPlanFileEditorChrome ? (
							<div className="ref-editor-plan-chrome">
								<VoidSelect
									variant="compact"
									ariaLabel={t('plan.review.model')}
									value={editorPlanBuildModelId}
									disabled={editorPlanFileIsBuilt}
									onChange={setEditorPlanBuildModelId}
									options={[
										{ value: '', label: t('plan.review.pickModel'), disabled: true },
										...modelPickerItems.map((model) => ({ value: model.id, label: model.label })),
									]}
								/>
								{editorPlanFileIsBuilt ? (
									<span className="ref-editor-plan-built" role="status">
										{t('app.planEditorBuilt')}
									</span>
								) : (
									<button
										type="button"
										className="ref-editor-plan-build-btn"
										disabled={awaitingReply || !editorPlanBuildModelId.trim() || modelPickerItems.length === 0}
										onClick={() => onExecutePlanFromEditor(editorPlanBuildModelId)}
									>
										{t('plan.review.build')}
									</button>
								)}
							</div>
						) : null}
					</div>
				</div>
			</div>
			) : null}
			<div className="ref-editor-canvas">
				<div className={`ref-editor-pane${markdownPaneMode === 'preview' ? ' ref-editor-pane--md-preview' : ''}`}>
					{markdownPaneMode === 'preview' ? (
						<div className="ref-editor-md-preview-scroll" role="document" aria-label={t('app.editorMarkdownPreview')}>
							<ChatMarkdown content={markdownPreviewContent} />
						</div>
					) : (
						<div className="ref-monaco-fill">
							{activeEditorInlineDiff ? (
								<DiffEditor
									key={`diff:${filePath}`}
									height="100%"
									theme={monacoChromeTheme}
									original={activeEditorInlineDiff.originalContent}
									modified={activeEditorInlineDiff.modifiedContent ?? editorValue}
									originalModelPath={monacoOriginalDocumentPath}
									modifiedModelPath={monacoDocumentPath || filePath}
									language={languageFromFilePath(filePath)}
									onMount={handleMonacoDiffMount}
									// info modified 侧即共享缓冲模型：diff 关闭销毁会把共享模型一并销毁，必须保留
									keepCurrentModifiedModel
									options={{
										...editorSettingsToMonacoOptions(editorSettings, true),
										// info 每组常驻面板各自挂载实例：挂载时容器布局可能未就绪，需持续观测重排
										automaticLayout: true,
										// info diff 布局/空白/移动块/折叠未更改区域均由编辑器设置驱动（标题栏「更多」菜单切换）
										renderSideBySide: editorSettings.diffRenderSideBySide,
										ignoreTrimWhitespace: editorSettings.diffIgnoreTrimWhitespace,
										experimental: { showMoves: editorSettings.diffShowMoves },
										hideUnchangedRegions: { enabled: editorSettings.diffHideUnchangedRegions },
										originalEditable: false,
										enableSplitViewResizing: false,
										scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
									}}
								/>
							) : (
								<Editor
									key={filePath}
									height="100%"
									theme={monacoChromeTheme}
									path={monacoDocumentPath || filePath}
									language={languageFromFilePath(filePath)}
									value={editorValue}
									onChange={(value) => onEditorValueChange(value ?? '')}
									onMount={handleMonacoMount}
									// info 模型跨实例保留：切换文件/面板重挂不销毁共享缓冲（模型即未保存内容真相源，
									// info 销毁时机由 tab 终关统一接管）
									keepCurrentModel
									options={{
										...editorSettingsToMonacoOptions(editorSettings, editorReadOnly || editorLocked),
										// info 每组常驻面板各自挂载实例：挂载时容器布局可能未就绪，需持续观测重排
										automaticLayout: true,
										// info 单定义 Ctrl+Click 直接跳转（peek 视图依赖目标 model 可解析，未打开文件会静默失败），
										// info 跳转由 editorOpener 接管转工作区 tab 打开
										definitionLinkOpensInPeek: false,
										scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
									}}
								/>
							)}
						</div>
					)}
				</div>
			</div>
		</>
	);
});
