/**
 * useFileOperations 保存链只读 glob 门禁测试：
 * 保存与保存并关闭都把 files.readonlyInclude / files.readonlyExclude 随 fs:writeFile 下发主进程。
 */

import { act, renderHook } from '@testing-library/react';
import type { EditorTab } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';
import { useFileOperations, type UseFileOperationsParams } from '../../../../../../agent-chat/src/hooks/useFileOperations';

/** 只读 glob 配置（include 非空即启用门禁） */
const READONLY_GLOBS = { include: ['readonly/**'], exclude: ['readonly/keep.ts'] };

/** 构造 shell 桩：读盘成功、写盘成功 */
function makeShell() {
	/** invoke 桩（仅关心 fs:readFile / fs:writeFile） */
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'fs:readFile') {
			return { ok: true, content: 'next' };
		}
		if (channel === 'fs:writeFile') {
			return { ok: true };
		}
		return undefined;
	});
	return invoke;
}

/** 构造 hook 参数（覆盖保存链所需最小上下文） */
function makeParams(invoke: jest.Mock, over: Partial<UseFileOperationsParams> = {}): UseFileOperationsParams {
	/** 状态写入口桩 */
	const noop = jest.fn();
	return {
		shell: { invoke } as unknown as NonNullable<Window['yunaShell']>,
		t: ((key: string) => key) as unknown as UseFileOperationsParams['t'],
		workspace: 'D:/proj',
		folders: [],
		layoutMode: 'editor',
		setLayoutMode: noop,
		isEditorLayout: true,
		currentId: null,
		refreshGit: jest.fn(async () => undefined),
		refreshThreads: jest.fn(async () => undefined),
		clearWorkspaceConversationState: noop,
		setWorkspace: noop,
		setWorkspacePickerOpen: noop,
		applyWorkspacePath: jest.fn(async () => undefined),
		openTabs: [],
		setOpenTabs: noop,
		activeTabId: null,
		setActiveTabId: noop,
		filePath: 'a.ts',
		setFilePath: noop,
		editorValue: 'next',
		setEditorValue: noop,
		setEditorInlineDiffByPath: noop,
		setSaveToastKey: noop,
		setSaveToastVisible: noop,
		editorLoadRequestRef: { current: 0 },
		pendingEditorHighlightRangeRef: { current: null },
		editorTerminalCreateLockRef: { current: false },
		pendingShellIntegrationNonceRef: { current: null },
		setEditorTerminalSessions: noop,
		setActiveEditorTerminalId: noop,
		setEditorTerminalVisible: noop,
		setTerminalMenuOpen: noop,
		readonlyGlobs: READONLY_GLOBS,
		...over,
	};
}

/** 取指定通道的调用参数 */
function callOf(invoke: jest.Mock, channel: string): unknown[] | undefined {
	return invoke.mock.calls.find((call) => call[0] === channel);
}

describe('useFileOperations 保存链只读 glob 门禁', () => {
	it('onSaveFile：fs:writeFile 携带 readonlyGlobs 与 rootKey', async () => {
		const invoke = makeShell();
		const { result } = renderHook(() => useFileOperations(makeParams(invoke)));
		await act(async () => {
			await result.current.onSaveFile();
		});
		const writeCall = callOf(invoke, 'fs:writeFile');
		expect(writeCall).toEqual([
			'fs:writeFile',
			'a.ts',
			'next',
			'',
			{ rootKey: 'main', readonlyGlobs: READONLY_GLOBS },
		]);
	});

	it('saveAndCloseDirty：fs:writeFile 携带 readonlyGlobs 与 rootKey', async () => {
		const invoke = makeShell();
		/** 未保存标签（保存并关闭链路入口） */
		const tab: EditorTab = { id: 'tab:a.ts', filePath: 'a.ts', dirty: true, draft: 'next' };
		const { result } = renderHook(() =>
			useFileOperations(
				makeParams(invoke, { openTabs: [tab], filePath: 'a.ts' })
			),
		);
		// 触发关闭确认（dirty 标签进入待确认态）后再执行保存并关闭
		act(() => {
			result.current.onCloseTab(tab.id);
		});
		await act(async () => {
			await result.current.saveAndCloseDirty();
		});
		const writeCall = callOf(invoke, 'fs:writeFile');
		// info 主项目标签不带 rootKey 字段（主进程按缺省视为主项目），只读 glob 照常下发
		expect(writeCall).toEqual([
			'fs:writeFile',
			'a.ts',
			'next',
			'',
			{ rootKey: undefined, readonlyGlobs: READONLY_GLOBS },
		]);
	});
});
