/**
 * useFileOperations editor 终端创建生命周期测试：
 * - 正常创建返回会话并写入会话列表与活动 id；
 * - 工作区切换/面板关闭（代次变化）后返回的过期会话被终止且不进入会话列表；
 * - 关闭面板终止当前全部会话并清空状态。
 */

import { act, renderHook } from '@testing-library/react';
import { useFileOperations, type UseFileOperationsParams } from '../../../../../../agent-chat/src/hooks/useFileOperations';
import type { EditorPtySession } from '../../../../../../agent-chat/src/hooks/useEditorTabs';

/** 构造 shell 桩：sessionCreate 由外部控制返回，记录 kill 调用 */
function makeShell(createResult: { ok: boolean; session?: { id: string }; error?: string }) {
	/** invoke 桩 */
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'term:sessionCreate') {
			return createResult;
		}
		if (channel === 'term:sessionKill') {
			return { ok: true };
		}
		return undefined;
	});
	return invoke;
}

/** 构造 hook 参数（覆盖终端创建链所需最小上下文） */
function makeParams(
	invoke: jest.Mock,
	sessionsRef: { current: EditorPtySession[] },
	activeRef: { current: string | null },
	over: Partial<UseFileOperationsParams> = {},
): UseFileOperationsParams {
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
		filePath: '',
		setFilePath: noop,
		editorValue: '',
		setEditorValue: noop,
		setEditorInlineDiffByPath: noop,
		setSaveToastKey: noop,
		setSaveToastVisible: noop,
		editorLoadRequestRef: { current: 0 },
		pendingEditorHighlightRangeRef: { current: null },
		editorTerminalCreateLockRef: { current: false },
		pendingShellIntegrationNonceRef: { current: null },
		editorTerminalSessionsRef: sessionsRef,
		setEditorTerminalSessions: ((updater: unknown) => {
			sessionsRef.current =
				typeof updater === 'function'
					? (updater as (prev: EditorPtySession[]) => EditorPtySession[])(sessionsRef.current)
					: (updater as EditorPtySession[]);
		}) as UseFileOperationsParams['setEditorTerminalSessions'],
		setActiveEditorTerminalId: (id: string | null) => {
			activeRef.current = id;
		},
		setEditorTerminalVisible: noop,
		setTerminalMenuOpen: noop,
		...over,
	};
}

describe('useFileOperations editor 终端创建与回收', () => {
	beforeEach(() => {
		jest.restoreAllMocks();
	});

	it('正常创建：会话写入列表并设为活动会话', async () => {
		const invoke = makeShell({ ok: true, session: { id: 's-new' } });
		const sessionsRef = { current: [] as EditorPtySession[] };
		const activeRef = { current: null as string | null };
		const { result } = renderHook(() =>
			useFileOperations(makeParams(invoke, sessionsRef, activeRef)),
		);

		await act(async () => {
			await result.current.appendEditorTerminal();
		});

		expect(invoke).toHaveBeenCalledWith('term:sessionCreate', expect.any(Object));
		expect(sessionsRef.current.map((s) => s.id)).toEqual(['s-new']);
		expect(activeRef.current).toBe('s-new');
	});

	it('创建在途时代次变化：过期会话被终止且不进入列表', async () => {
		/** 手动控制 sessionCreate 返回 */
		let resolveCreate: (value: { ok: boolean; session?: { id: string } }) => void = () => undefined;
		const createPromise = new Promise<{ ok: boolean; session?: { id: string } }>((resolve) => {
			resolveCreate = resolve;
		});
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'term:sessionCreate') {
				return createPromise;
			}
			if (channel === 'term:sessionKill') {
				return { ok: true };
			}
			return undefined;
		});
		const sessionsRef = { current: [] as EditorPtySession[] };
		const activeRef = { current: null as string | null };
		const epochRef = { current: 0 };
		const lockRef = { current: false };
		const { result } = renderHook(() =>
			useFileOperations(
				makeParams(invoke, sessionsRef, activeRef, {
					editorTerminalWorkspaceEpochRef: epochRef,
					editorTerminalCreateLockRef: lockRef,
				}),
			),
		);

		/** 发起创建（不等待完成） */
		let pendingCreate: Promise<void> = Promise.resolve();
		act(() => {
			pendingCreate = result.current.appendEditorTerminal();
		});
		// 等待 invoke 被调用
		await act(async () => {
			await Promise.resolve();
		});
		expect(invoke).toHaveBeenCalledWith('term:sessionCreate', expect.anything());

		// 模拟工作区切换：代次递增并释放旧创建锁
		act(() => {
			epochRef.current += 1;
			lockRef.current = false;
		});

		await act(async () => {
			resolveCreate({ ok: true, session: { id: 's-stale' } });
			await pendingCreate;
		});

		expect(invoke).toHaveBeenCalledWith('term:sessionKill', 's-stale');
		expect(sessionsRef.current).toEqual([]);
		expect(activeRef.current).toBeNull();
		// 过期创建不释放新代次锁（锁保持在新代次创建方手中）
		expect(lockRef.current).toBe(false);
	});

	it('closeEditorTerminalPanel 终止全部会话、清空状态并递增代次', async () => {
		const invoke = makeShell({ ok: true, session: { id: 's-new' } });
		const sessionsRef = {
			current: [
				{ id: 's-1', title: '终端 1' },
				{ id: 's-2', title: '终端 2' },
			] as EditorPtySession[],
		};
		const activeRef = { current: 's-2' as string | null };
		const epochRef = { current: 0 };
		const { result } = renderHook(() =>
			useFileOperations(
				makeParams(invoke, sessionsRef, activeRef, {
					editorTerminalWorkspaceEpochRef: epochRef,
				}),
			),
		);

		act(() => {
			result.current.closeEditorTerminalPanel();
		});

		expect(invoke).toHaveBeenCalledWith('term:sessionKill', 's-1');
		expect(invoke).toHaveBeenCalledWith('term:sessionKill', 's-2');
		expect(sessionsRef.current).toEqual([]);
		expect(activeRef.current).toBeNull();
		expect(epochRef.current).toBe(1);
	});
});
