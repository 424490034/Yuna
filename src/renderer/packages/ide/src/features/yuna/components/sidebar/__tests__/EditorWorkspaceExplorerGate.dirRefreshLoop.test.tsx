/**
 * EditorWorkspaceExplorerGate 定向刷新信号回环回归测试（P0 防复发）：
 * 非空信号 → 本地转存 → 消费回调 → refreshTreeDirs([]) 真置空（null）→ Gate 不再转存。
 * 空信号到达不转存；同一非空信号引用不重复转存。
 */

import { act, render } from '@testing-library/react';
import React from 'react';

/** actions/meta context 替身（记录交互序） */
const mockRefreshTreeDirs = jest.fn();
/** 全局信号状态（测试驱动） */
let mockTreeDirRefresh: { targets: { rootKey: string; rel: string }[] } | null = null;
/** meta 订阅者集合（模拟 context 更新广播） */
const metaListeners = new Set<() => void>();

jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellGitFiles: () => ({ gitPathStatus: {} }),
	useAppShellGitMeta: () => {
		// info 模拟 context 订阅：state 变化通知重渲染
		const [, force] = React.useReducer((n: number) => n + 1, 0);
		React.useEffect(() => {
			metaListeners.add(force);
			return () => {
				metaListeners.delete(force);
			};
		}, []);
		return { treeEpoch: 0, treeDirRefresh: mockTreeDirRefresh };
	},
	useAppShellGitActions: () => ({ refreshTreeDirs: mockRefreshTreeDirs }),
}));

// info ExplorerTree 替身：记录收到的 dirRefresh 并在其变化时模拟消费完成
const treePropsLog: Array<{ dirRefresh: unknown; consumed: unknown }> = [];
/** 记录 props 的树替身组件（具名以过 react/display-name） */
const MockExplorerTree = React.forwardRef((props: Record<string, unknown>, _ref: unknown) => {
	treePropsLog.push({ dirRefresh: props.dirRefresh, consumed: props.onDirRefreshConsumed });
	return null;
});
MockExplorerTree.displayName = 'MockExplorerTree';
jest.mock('../../../../../../../agent-chat/src/explorer/ExplorerTree', () => ({
	ExplorerTree: MockExplorerTree,
}));

import { EditorWorkspaceExplorerGate } from '../../../../../../../agent-chat/src/components/sidebar/EditorWorkspaceExplorerGate';

/** 渲染最小 Gate（仅订阅链路相关 props） */
function renderGate(): ReturnType<typeof render> {
	return render(
		<EditorWorkspaceExplorerGate
			shell={{} as NonNullable<Window['yunaShell']>}
			workspace="/ws"
			editorSidebarRevealTarget={null}
			workspaceExplorerActions={null}
			referenceActionDeps={{} as never}
			folders={[]}
			referencePathStatus={{}}
			onExplorerOpenFile={() => undefined}
			onExplorerReferenceOpenFile={() => undefined}
			treeRef={React.createRef()}
			clipboard={null}
			setClipboard={() => undefined}
			onFindInFolder={() => undefined}
			onRemoveReferenceFolder={async () => true}
			openTabs={[]}
			onReorderReferenceFolders={async () => undefined}
			onDontAskDelete={() => undefined}
			focusEditor={() => undefined}
		/>,
	);
}

/** 广播全局信号变化 */
function notifyMeta(): void {
	for (const listener of [...metaListeners]) {
		act(() => listener());
	}
}

describe('Gate 定向刷新信号回环（P0 防复发）', () => {
	beforeEach(() => {
		mockRefreshTreeDirs.mockReset();
		mockRefreshTreeDirs.mockImplementation((targets: { rootKey: string; rel: string }[]) => {
			// info 与真实现同语义：空数组真置 null，非空产生新信号
			mockTreeDirRefresh = targets.length === 0 ? null : { targets: [...targets] };
			notifyMeta();
		});
		treePropsLog.length = 0;
		mockTreeDirRefresh = null;
	});

	it('非空信号：转存 → 消费回调 → 置空为 null → 不再转存（回环闭合）', () => {
		renderGate();
		const signal = { targets: [{ rootKey: 'rk', rel: 'src' }] };
		mockTreeDirRefresh = signal;
		notifyMeta();
		// info Gate 已转存非空信号给树
		const passed = treePropsLog.at(-1)?.dirRefresh;
		expect(passed).toEqual(signal);
		// info explorer 消费完成 → 回调 refreshTreeDirs([]) → 全局真置 null
		const consumed = treePropsLog.at(-1)?.consumed as () => void;
		act(() => consumed());
		expect(mockTreeDirRefresh).toBeNull();
		expect(mockRefreshTreeDirs).toHaveBeenCalledWith([]);
		// info 置空（null）广播后 Gate 不再转存：树收到的 dirRefresh 回到 null 且不再产生消费回调
		notifyMeta();
		const after = treePropsLog.at(-1)?.dirRefresh;
		expect(after === null || after === undefined).toBe(true);
		// info 无回环：mockRefreshTreeDirs 只在消费回调处被调用一次
		expect(mockRefreshTreeDirs).toHaveBeenCalledTimes(1);
	});

	it('空信号（{targets:[]}）到达：不转存给树（防回环第二层）', () => {
		renderGate();
		const emptySignal = { targets: [] };
		mockTreeDirRefresh = emptySignal;
		notifyMeta();
		// info 树收到的最后一条 dirRefresh 不是这个空信号对象
		const passed = treePropsLog.at(-1)?.dirRefresh;
		expect(passed).not.toBe(emptySignal);
		expect(passed === null || passed === undefined).toBe(true);
	});
});
