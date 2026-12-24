/**
 * useWorkspaceFileWatcher 测试 — 防抖聚合后透传变更相对路径，多根/缺失路径退化为全量。
 */

import { act, renderHook } from '@testing-library/react';
import { useWorkspaceFileWatcher, type WorkspaceFsChangePayload } from '../useWorkspaceFileWatcher';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';

/** 主项目 folder 摘要 */
const FOLDERS: YunaFolder[] = [
	{ rootKey: 'main', absPath: 'D:/proj', name: 'proj', kind: 'main' },
	{ rootKey: 'ref', absPath: 'D:/ref', name: 'ref', kind: 'reference' },
];

/** 构造 shell 桩：记录 fs:watchSync 调用并暴露订阅回调 */
function makeShell() {
	let listener: ((payload: { rootKey?: string; paths?: string[] }) => void) | null = null;
	const invoke = jest.fn(async () => undefined);
	const subscribeWorkspaceFsChanged = jest.fn(
		(callback: (payload: { rootKey?: string; paths?: string[] }) => void) => {
			listener = callback;
			return () => {
				listener = null;
			};
		},
	);
	return {
		shell: { invoke, subscribeWorkspaceFsChanged } as unknown as NonNullable<Window['yunaShell']>,
		emit: (payload: { rootKey?: string; paths?: string[] }) => listener?.(payload),
	};
}

beforeEach(() => {
	jest.useFakeTimers();
});

afterEach(() => {
	jest.useRealTimers();
});

describe('useWorkspaceFileWatcher', () => {
	it('单根事件防抖后透传 rootKey 与变更相对路径', () => {
		const { shell, emit } = makeShell();
		const onFsChanged = jest.fn();
		renderHook(() => useWorkspaceFileWatcher({ shell, folders: FOLDERS, onFsChanged, debounceMs: 10 }));
		act(() => {
			emit({ rootKey: 'main', paths: ['src/a.ts', 'src/b.ts'] });
			emit({ rootKey: 'main', paths: ['src/a.ts'] });
			jest.advanceTimersByTime(10);
		});
		expect(onFsChanged).toHaveBeenCalledTimes(1);
		expect(onFsChanged).toHaveBeenCalledWith({ rootKey: 'main', paths: ['src/a.ts', 'src/b.ts'] });
	});

	it('多根事件合并为全量（payload 为空对象）', () => {
		const { shell, emit } = makeShell();
		const onFsChanged = jest.fn();
		renderHook(() => useWorkspaceFileWatcher({ shell, folders: FOLDERS, onFsChanged, debounceMs: 10 }));
		act(() => {
			emit({ rootKey: 'main', paths: ['src/a.ts'] });
			emit({ rootKey: 'ref', paths: ['doc.md'] });
			jest.advanceTimersByTime(10);
		});
		const payload = onFsChanged.mock.calls[0][0] as WorkspaceFsChangePayload;
		expect(payload).toEqual({});
	});

	it('缺失路径（整根变更）退化为仅 rootKey，不带 paths', () => {
		const { shell, emit } = makeShell();
		const onFsChanged = jest.fn();
		renderHook(() => useWorkspaceFileWatcher({ shell, folders: FOLDERS, onFsChanged, debounceMs: 10 }));
		act(() => {
			emit({ rootKey: 'main' });
			jest.advanceTimersByTime(10);
		});
		expect(onFsChanged).toHaveBeenCalledWith({ rootKey: 'main' });
	});

	it('单次变更路径达到上限时退化为仅 rootKey，不带 paths', () => {
		const { shell, emit } = makeShell();
		const onFsChanged = jest.fn();
		renderHook(() => useWorkspaceFileWatcher({ shell, folders: FOLDERS, onFsChanged, debounceMs: 10 }));
		act(() => {
			emit({ rootKey: 'main', paths: Array.from({ length: 200 }, (_, index) => `src/f${index}.ts`) });
			jest.advanceTimersByTime(10);
		});
		expect(onFsChanged).toHaveBeenCalledWith({ rootKey: 'main' });
	});

	it('folders 变化时同步主进程监听集合', () => {
		const { shell } = makeShell();
		const onFsChanged = jest.fn();
		renderHook(() => useWorkspaceFileWatcher({ shell, folders: FOLDERS, onFsChanged, debounceMs: 10 }));
		expect(shell.invoke).toHaveBeenCalledWith(
			'fs:watchSync',
			FOLDERS.map((f) => ({ rootKey: f.rootKey, absPath: f.absPath, exists: f.exists })),
		);
	});
});
