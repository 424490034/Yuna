/**
 * useFileOperations 保存前磁盘对账测试 — mtime+size 一致短路整读，并透传读盘编码/行尾。
 */

import { act, renderHook } from '@testing-library/react';
import type { EditorTab } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';
import { useFileOperations, type UseFileOperationsParams } from '../../../../../../agent-chat/src/hooks/useFileOperations';
import { clearAllEditorDiskBaselines, setEditorDiskBaseline } from '../../../../../../agent-chat/src/utils/editorDiskBaseline';
import { clearAllEditorDiskMetas, getEditorDiskMeta, setEditorDiskMeta } from '../../../../../../agent-chat/src/utils/editorDiskMeta';

/** 活动 tab（主项目） */
const TAB: EditorTab = { id: 'tab:a.ts', filePath: 'a.ts', dirty: true };

/** 构造 shell 桩：按通道返回 stat/read/write 响应 */
function makeShell(stat: { size: number; mtimeMs: number }, diskContent: string) {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'fs:stat') {
			return { ok: true, ...stat };
		}
		if (channel === 'fs:readFile') {
			return { ok: true, content: diskContent };
		}
		if (channel === 'fs:writeFile') {
			return { ok: true, encoding: 'gb18030', lineEndings: 'CRLF', size: 9, mtimeMs: 2000 };
		}
		return undefined;
	});
	return invoke;
}

/** 构造 hook 参数（覆盖保存链所需最小上下文） */
function makeParams(invoke: jest.Mock): UseFileOperationsParams {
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
		openTabs: [TAB],
		setOpenTabs: noop,
		activeTabId: TAB.id,
		setActiveTabId: noop,
		filePath: 'a.ts',
		setFilePath: noop,
		editorValue: 'buffer',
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
	};
}

/** 取指定通道的调用参数 */
function callsOf(invoke: jest.Mock, channel: string): unknown[][] {
	return invoke.mock.calls.filter((call) => call[0] === channel) as unknown[][];
}

beforeEach(() => {
	clearAllEditorDiskMetas();
	clearAllEditorDiskBaselines();
});

describe('onSaveFile 磁盘对账短路', () => {
	it('mtime+size 与基线一致：跳过整读，直接按登记编码/行尾写盘', async () => {
		setEditorDiskBaseline(TAB.id, 'disk');
		setEditorDiskMeta(TAB.id, { encoding: 'gb18030', lineEndings: 'CRLF', size: 6, mtimeMs: 1000 });
		const invoke = makeShell({ size: 6, mtimeMs: 1000 }, 'disk');
		const { result } = renderHook(() => useFileOperations(makeParams(invoke)));
		await act(async () => {
			await result.current.onSaveFile();
		});
		expect(callsOf(invoke, 'fs:stat')).toHaveLength(1);
		expect(callsOf(invoke, 'fs:readFile')).toHaveLength(0);
		const writeCall = callsOf(invoke, 'fs:writeFile')[0];
		expect(writeCall).toBeDefined();
		expect(writeCall[2]).toBe('buffer');
		expect(writeCall[3]).toBe('gb18030');
		expect(writeCall[4]).toMatchObject({ rootKey: 'main', lineEndings: 'CRLF' });
		// info 写盘响应刷新元信息，下次保存继续短路
		expect(getEditorDiskMeta(TAB.id)).toMatchObject({ size: 9, mtimeMs: 2000, encoding: 'gb18030' });
	});

	it('mtime 变化：退回整读对账，内容与基线一致时不弹覆盖确认', async () => {
		setEditorDiskBaseline(TAB.id, 'disk');
		setEditorDiskMeta(TAB.id, { encoding: 'utf8', lineEndings: 'LF', size: 6, mtimeMs: 1000 });
		const invoke = makeShell({ size: 6, mtimeMs: 9999 }, 'disk');
		const { result } = renderHook(() => useFileOperations(makeParams(invoke)));
		await act(async () => {
			await result.current.onSaveFile();
		});
		expect(callsOf(invoke, 'fs:readFile')).toHaveLength(1);
		expect(callsOf(invoke, 'fs:writeFile')).toHaveLength(1);
	});
});
