/** useOpenEditorsSaveWiring — Open Editors「保存全部」接线（批量落盘 + 防重入 + 保存提示） */

import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import type { EditorTab } from '../../../../../agent-chat/src/components/editor/EditorTabBar';
import { saveTabs } from '../explorer/utils/saveTabs';

/** 桌面壳 API 类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 保存全部接线入参 */
export type UseOpenEditorsSaveWiringParams = {
	/** 桌面壳 API */
	shell: Shell | undefined;
	/** 按标签解析共享模型 */
	resolveGroupModel: (tabId: string) => MonacoEditorNS.ITextModel | null;
	/** 读取单值编辑器缓冲（外部 store，避免根组件随打字重渲染） */
	getEditorValue: () => string;
	/** 保存成功后登记保存版本 */
	markTabSavedVersion: (tabId: string) => void;
	/** 刷新 Git 状态 */
	refreshGit: () => void | Promise<unknown>;
	/** 写入标签池 */
	setOpenTabs: Dispatch<SetStateAction<EditorTab[]>>;
	/** 保存提示 key 递增 */
	setSaveToastKey: Dispatch<SetStateAction<number>>;
	/** 保存提示可见性 */
	setSaveToastVisible: Dispatch<SetStateAction<boolean>>;
};

/** 保存全部接线返回值 */
export type OpenEditorsSaveWiringResult = {
	/** 保存全部进行中 */
	saveAllInProgress: boolean;
	/** 保存全部（仅待保存集合） */
	onSaveAllOpenEditors: (tabs: readonly EditorTab[]) => Promise<void>;
};

/** Open Editors「保存全部」接线 */
export function useOpenEditorsSaveWiring({
	shell,
	resolveGroupModel,
	getEditorValue,
	markTabSavedVersion,
	refreshGit,
	setOpenTabs,
	setSaveToastKey,
	setSaveToastVisible,
}: UseOpenEditorsSaveWiringParams): OpenEditorsSaveWiringResult {
	/** 批量保存进行中状态 */
	const [saveAllInProgress, setSaveAllInProgress] = useState(false);
	/** 批量保存防重入 ref */
	const saveAllInProgressRef = useRef(false);

	/** 保存全部：批量落盘待保存集合（独立防重入标志，避免并发写盘） */
	const onSaveAllOpenEditors = useCallback(
		async (tabs: readonly EditorTab[]) => {
			if (!shell || saveAllInProgressRef.current) {
				return;
			}
			saveAllInProgressRef.current = true;
			setSaveAllInProgress(true);
			try {
				await saveTabs(
					shell,
					tabs,
					(tab) => resolveGroupModel(tab.id)?.getValue() ?? tab.draft ?? getEditorValue(),
					{ onTabSaved: markTabSavedVersion, refreshGit: refreshGit },
				);
				setOpenTabs((prev) =>
					prev.map((tab) =>
						tabs.some((x) => x.id === tab.id) ? { ...tab, dirty: false, draft: undefined } : tab,
					),
				);
				setSaveToastKey((k) => k + 1);
				setSaveToastVisible(true);
				setTimeout(() => setSaveToastVisible(false), 1900);
			} finally {
				saveAllInProgressRef.current = false;
				setSaveAllInProgress(false);
			}
		},
		[shell, resolveGroupModel, getEditorValue, markTabSavedVersion, refreshGit, setOpenTabs, setSaveToastKey, setSaveToastVisible],
	);

	return { saveAllInProgress, onSaveAllOpenEditors };
}
