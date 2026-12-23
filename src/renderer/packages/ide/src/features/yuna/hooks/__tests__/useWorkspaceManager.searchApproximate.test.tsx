/**
 * useWorkspaceManager 搜索结果完整性标记测试：approximate 透传、多根聚合与字段缺省兼容。
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { useWorkspaceManager, type WorkspaceFileSearchResult } from '../../../../../../agent-chat/src/hooks/useWorkspaceManager';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
	readLocal: jest.fn(() => undefined),
	writeLocal: jest.fn(),
}));

jest.mock('../../../../../../agent-chat/src/extensions/extHostRuntime', () => ({
	syncWorkspaceBridgeFromRpc: jest.fn(async () => undefined),
}));

/** 主项目 + 参考项目 folder 桩 */
const FOLDERS: YunaFolder[] = [
	{ rootKey: 'main', absPath: 'D:/proj', name: 'proj', kind: 'main' },
	{ rootKey: 'ref', absPath: 'D:/ref', name: 'ref', kind: 'reference' },
];

/** 单根搜索结果响应（与主进程 workspace:searchFiles 同形，approximate 可缺省） */
type SearchResponse = {
	ok: boolean;
	items: Array<{ path: string; label: string; description: string }>;
	approximate?: boolean;
};

/** 构造按通道分发的 shell 桩（searchFiles 响应由调用方按 rootKey 提供） */
function makeShell(searchByRoot: (rootKey: string | undefined) => SearchResponse) {
	const invoke = jest.fn(async (channel: string, ...args: unknown[]): Promise<unknown> => {
		if (channel === 'workspace:get') {
			return { ok: true, folders: FOLDERS };
		}
		if (channel === 'workspace:listRecents') {
			return { paths: [], workspaceFiles: [], recents: [], refsByPath: {} };
		}
		if (channel === 'workspace:ensureGlobalRoot') {
			return { ok: false };
		}
		if (channel === 'workspace:searchFiles') {
			const payload = (args[0] ?? {}) as { rootKey?: string };
			return searchByRoot(payload.rootKey);
		}
		return undefined;
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染 hook 并切到工作区，等待 folder 列表就绪 */
async function renderWorkspace(searchByRoot: (rootKey: string | undefined) => SearchResponse) {
	const shell = makeShell(searchByRoot);
	const { result } = renderHook(() => useWorkspaceManager(shell));
	act(() => {
		result.current.setWorkspace('D:/proj');
	});
	await waitFor(() => expect(result.current.folders).toHaveLength(FOLDERS.length));
	return result;
}

describe('useWorkspaceManager 搜索结果完整性标记', () => {
	it('参考项目近似时主结果聚合为近似，且条目保留 rootKey 前缀', async () => {
		const result = await renderWorkspace((rootKey) =>
			rootKey === 'ref'
				? {
						ok: true,
						approximate: true,
						items: [{ path: 'src/ref.ts', label: 'ref.ts', description: 'src' }],
					}
				: { ok: true, items: [{ path: 'src/main.ts', label: 'main.ts', description: 'src' }] },
		);
		let search: WorkspaceFileSearchResult | undefined;
		await act(async () => {
			search = await result.current.searchFiles('ma', [], 60, []);
		});
		expect(search?.approximate).toBe(true);
		expect(search?.items.map((item) => item.path)).toEqual(['src/main.ts', 'ref::src/ref.ts']);
	});

	it('各结果组均缺少 approximate 字段时按精确处理（向后兼容）', async () => {
		const result = await renderWorkspace(() => ({
			ok: true,
			items: [{ path: 'src/a.ts', label: 'a.ts', description: 'src' }],
		}));
		let search: WorkspaceFileSearchResult | undefined;
		await act(async () => {
			search = await result.current.searchFiles('a', [], 60, []);
		});
		expect(search?.approximate).toBe(false);
	});

	it('无工作区时返回空结果且不标记近似', async () => {
		const shell = makeShell(() => ({ ok: true, items: [] }));
		const { result } = renderHook(() => useWorkspaceManager(shell));
		let search: WorkspaceFileSearchResult | undefined;
		await act(async () => {
			search = await result.current.searchFiles('a', [], 60, []);
		});
		expect(search).toEqual({ items: [], approximate: false });
	});
});
