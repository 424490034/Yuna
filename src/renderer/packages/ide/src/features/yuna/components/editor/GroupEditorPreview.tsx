/**
 * GroupEditorPreview：非活动组的编辑器内容预览。
 * 多分组拆分后两个窗口同时显示当前文件（同 path 共享 model）；活动组保持完整 EditorPane。
 * 只读：防止绕过保存链路的脏写；点击组内任意位置即激活该组（激活后获得可编辑完整面板）。
 */

import '../../utils/monacoSetup';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import { memo, useCallback, useEffect, useRef } from 'react';
import { Editor } from '@monaco-editor/react';
import { editorSettingsToMonacoOptions, type EditorSettings } from './EditorSettingsPanel';
import { takeEditorViewState, saveEditorViewState } from '../../utils/monacoModelRegistry';

/** 预览面板 props */
export type GroupEditorPreviewProps = {
	/** 所属组 id（视图态存取键） */
	groupId: string;
	/** 组内活动 tab id（视图态存取键） */
	tabId: string | null;
	/** Monaco model 路径（与活动 EditorPane 的 monacoDocumentPath 同源派生，保证命中同一模型） */
	modelPath: string;
	/** 语言（按文件扩展名派生） */
	language: string;
	/** Monaco 主题 */
	theme: string;
	/** 编辑器设置 */
	editorSettings: EditorSettings;
	/** 当前文件内容（编辑器缓冲同源；model 为空时回填，已同步时不覆盖） */
	content: string;
};

/** 非活动组编辑器预览（model 共享，内容与活动组实时一致） */
export const GroupEditorPreview = memo(function GroupEditorPreview({
	groupId,
	tabId,
	modelPath,
	language,
	theme,
	editorSettings,
	content,
}: GroupEditorPreviewProps) {
	// Monaco 实例引用（视图态存取）
	const editorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
	// 视图态恢复一次性标记（同 tab 仅恢复一次）
	const restoreDoneRef = useRef(false);

	/** 挂载：登记引用 + 恢复该组该页视图态 + 空模型回填内容 */
	const handleMount = useCallback(
		(ed: MonacoEditorNS.IStandaloneCodeEditor) => {
			editorRef.current = ed;
			if (!restoreDoneRef.current && groupId && tabId) {
				const saved = takeEditorViewState(groupId, tabId);
				if (saved) {
					ed.restoreViewState(saved as Parameters<MonacoEditorNS.IStandaloneCodeEditor['restoreViewState']>[0]);
				}
				restoreDoneRef.current = true;
			}
			// info 同 path model 由活动 EditorPane 的 value 驱动；预览后挂载时 model 可能尚为空，回填一次
			// info（非空不覆盖：活动组的后续编辑经共享 model 自动同步到本预览）
			const model = ed.getModel();
			if (model && model.getValue().length === 0 && content.length > 0) {
				model.setValue(content);
			}
		},
		[groupId, tabId, content]
	);

	// 卸载前保存视图态（切组/切页时滚动与光标不丢）
	useEffect(() => {
		return () => {
			const ed = editorRef.current;
			if (ed && groupId && tabId) {
				saveEditorViewState(groupId, tabId, ed.saveViewState());
			}
		};
	}, [groupId, tabId]);

	// info 内容异步到达后回填（model 仍为空时写入自身文件内容；非空不覆盖防串组污染）
	useEffect(() => {
		if (!content) return;
		const model = editorRef.current?.getModel();
		if (model && model.getValue().length === 0) {
			model.setValue(content);
		}
	}, [content]);

	if (!tabId || !modelPath) {
		return null;
	}
	return (
		<div className="ref-group-editor-preview" data-preview-group={groupId}>
			<Editor
				height="100%"
				theme={theme}
				path={modelPath}
				language={language}
				onMount={handleMount}
				options={{
					...editorSettingsToMonacoOptions(editorSettings, true),
					scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
				}}
			/>
		</div>
	);
});
