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
import { disposeLspBridge, refreshDiagnostics, registerLspBridge } from './lspBridge';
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
	editorValue: string;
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
	/** 多根 folder 列表（参考项目链接归属解析用） */
	folders?: YunaFolder[];
	/** 全量文件清单获取器（链接存在性探测优先走内存清单，零 RPC） */
	getFileList?: () => Promise<string[]>;
	/** 跨文件导航回调（import/definition 跳转）：参考项目携带 rootKey */
	onOpenFileAtLocation?: (relPath: string, line: number, rootKey?: string) => void;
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
	getFileList,
	onOpenFileAtLocation,
}: EditorPaneProps) {
	// 当前文件是否为 markdown（markdownPaneMode 仅对 .md/.mdx 文件非空）
	const isMarkdownFile = isMarkdownEditorPath(filePath);
	// info 预览窗格保持只读；源码模式与普通文件可编辑
	const editorReadOnly = isMarkdownFile && markdownPaneMode === 'preview';
	// Monaco 编辑器实例引用（LSP 桥与视图态存取共用）
	const editorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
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
					getEditor: () => editorRef.current,
					getWorkspaceRoot: () => workspaceRoot ?? '',
					getFolders: () => folders ?? [],
					getFileList: getFileList ?? (async () => []),
					onOpenLocation: onOpenFileAtLocation,
				});
			}
			if (!restoreDoneRef.current && groupId && activeTabId) {
				const saved = takeEditorViewState(groupId, activeTabId);
				if (saved) {
					ed.restoreViewState(saved as Parameters<MonacoEditorNS.IStandaloneCodeEditor['restoreViewState']>[0]);
				}
				restoreDoneRef.current = true;
			}
			onMonacoMount(ed, monacoNs);
		},
		[onMonacoMount, workspaceRoot, folders, getFileList, onOpenFileAtLocation, groupId, activeTabId]
	);

	// 卸载时清理 LSP 桥注册
	useEffect(
		() => () => {
			disposeLspBridge();
			editorRef.current = null;
			monacoNsRef.current = null;
		},
		[]
	);

	// 文件路径或内容变更后防抖刷新主进程 LSP 诊断（RPC 失败静默降级保留内置诊断）
	useEffect(() => {
		const fp = filePath.trim();
		const shellApi = window.yunaShell;
		const monacoNs = monacoNsRef.current;
		if (!fp || !shellApi || !monacoNs) {
			return undefined;
		}
		const timer = window.setTimeout(() => {
			void refreshDiagnostics(shellApi, monacoNs, editorRef.current, fp);
		}, 600);
		return () => {
			window.clearTimeout(timer);
		};
	}, [filePath, editorValue, workspaceRoot]);

	return (
		<>
			<div className="ref-editor-bc-toolbar-row">
				<div className="ref-editor-bc-toolbar-inner">
					<EditorFileBreadcrumb filePath={filePath} />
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
						<button type="button" className="ref-icon-tile" aria-label={t('app.reloadFileAria')} onClick={onLoadFile}>
							<IconRefresh />
						</button>
						<button
							type="button"
							className={`ref-editor-save${saveInProgress ? ' is-saving' : ''}`}
							disabled={editorReadOnly || saveInProgress}
							aria-busy={saveInProgress}
							title={editorReadOnly ? t('app.editorReadOnlySaveHint') : saveShortcutLabel()}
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
									onMount={onMonacoDiffMount}
									options={{
										...editorSettingsToMonacoOptions(editorSettings, true),
										renderSideBySide: false,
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
									options={{
										...editorSettingsToMonacoOptions(editorSettings, editorReadOnly),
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
