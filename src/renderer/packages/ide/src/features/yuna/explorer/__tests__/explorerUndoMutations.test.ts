/**
 * explorerUndoMutations 单测 — 写操作成功后记录逆动作；部分失败不记录；删除类不记录。
 */

import { createExplorerMutations, type CreateExplorerMutationsParams } from '../../../../../../agent-chat/src/hooks/useExplorerMutations';
import { clearExplorerUndoJournal, peekExplorerUndoEntry, redoExplorerAction, undoExplorerAction } from '../../../../../../agent-chat/src/explorer/explorerUndoJournal';

/** 通道桩实现 */
type InvokeImpl = (channel: string, ...args: unknown[]) => Promise<unknown>;

/** 构造写操作集（主根；fs 通道由 invokeImpl 决定） */
function makeMutations(invokeImpl: InvokeImpl) {
	/** 通道调用桩 */
	const invoke = jest.fn(invokeImpl);
	/** 参数集（仅提供本域使用的字段） */
	const params: CreateExplorerMutationsParams = {
		shell: { invoke } as unknown as NonNullable<Window['yunaShell']>,
		t: (key: string) => key,
		rootKey: 'main',
		folders: [],
		workspace: 'C:/ws',
		notifyError: jest.fn(),
		notifyInfo: jest.fn(),
		setOpenTabs: jest.fn(),
		activeTabId: null,
		setActiveTabId: jest.fn(),
		filePath: '',
		setFilePath: jest.fn(),
		setEditorValue: jest.fn(),
		setEditorInlineDiffByPath: jest.fn(),
		refreshGit: jest.fn(),
	};
	return { mutations: createExplorerMutations(params), invoke, params };
}

/** 按通道查找调用参数（取最后一次） */
function lastCallArgs(invoke: jest.Mock, channel: string): unknown[] | null {
	for (let i = invoke.mock.calls.length - 1; i >= 0; i--) {
		const call = invoke.mock.calls[i] as unknown[];
		if (call[0] === channel) {
			return call.slice(1);
		}
	}
	return null;
}

beforeEach(() => {
	clearExplorerUndoJournal();
});

describe('写操作撤销日志记录', () => {
	it('复制粘贴整体成功：记录一条，撤销删除副本', async () => {
		const { mutations, invoke } = makeMutations((channel, ...args) => {
			if (channel === 'fs:listDir') {
				return Promise.resolve({ ok: true, entries: [] });
			}
			if (channel === 'fs:copyEntry') {
				const nextName = String(args[2]);
				return Promise.resolve({ ok: true, rel: `dest/${nextName}` });
			}
			if (channel === 'fs:removeEntry') {
				return Promise.resolve({ ok: true });
			}
			return Promise.resolve({ ok: true });
		});
		const result = await mutations.pasteEntries(
			'dest',
			'copy',
			[
				{ rel: 'a.ts', isDir: false },
				{ rel: 'b.ts', isDir: false },
			],
			{}
		);
		expect(result.ok).toBe(true);
		expect(result.copied).toEqual(['dest/a.ts', 'dest/b.ts']);
		expect(result.moved).toEqual([]);
		expect(result.failed).toEqual([]);
		expect(peekExplorerUndoEntry()).not.toBeNull();
		const outcome = await undoExplorerAction();
		expect(outcome.status).toBe('done');
		expect(lastCallArgs(invoke, 'fs:removeEntry')).toEqual(['dest/b.ts']);
	});

	it('复制粘贴部分失败：记录一条撤销且逆动作只包含已完成条目', async () => {
		/** 复制调用计数 */
		let copyCount = 0;
		const { mutations, invoke } = makeMutations((channel) => {
			if (channel === 'fs:listDir') {
				return Promise.resolve({ ok: true, entries: [] });
			}
			if (channel === 'fs:copyEntry') {
				copyCount += 1;
				return copyCount === 1
					? Promise.resolve({ ok: true, rel: 'dest/a.ts' })
					: Promise.resolve({ ok: false, error: 'boom' });
			}
			if (channel === 'fs:removeEntry') {
				return Promise.resolve({ ok: true });
			}
			return Promise.resolve({ ok: true });
		});
		const result = await mutations.pasteEntries(
			'dest',
			'copy',
			[
				{ rel: 'a.ts', isDir: false },
				{ rel: 'b.ts', isDir: false },
			],
			{}
		);
		// 返回值字段：整体失败但已完成部分与失败项可区分
		expect(result.ok).toBe(false);
		expect(result.copied).toEqual(['dest/a.ts']);
		expect(result.moved).toEqual([]);
		expect(result.failed).toEqual(['b.ts']);
		// 已完成部分记录一条撤销，撤销只删除已完成副本
		expect(peekExplorerUndoEntry()).not.toBeNull();
		expect((await undoExplorerAction()).status).toBe('done');
		expect(lastCallArgs(invoke, 'fs:removeEntry')).toEqual(['dest/a.ts']);
	});

	it('剪切粘贴部分失败：撤销只移回已完成条目', async () => {
		/** 移动调用计数 */
		let moveCount = 0;
		const { mutations, invoke } = makeMutations((channel) => {
			if (channel === 'fs:listDir') {
				return Promise.resolve({ ok: true, entries: [] });
			}
			if (channel === 'fs:moveEntry') {
				moveCount += 1;
				// 仅第二条粘贴失败；撤销时的移回调用正常成功
				if (moveCount === 2) {
					return Promise.resolve({ ok: false, error: 'boom' });
				}
				return Promise.resolve({ ok: true, rel: moveCount === 1 ? 'dest/a.ts' : 'src/a.ts' });
			}
			return Promise.resolve({ ok: true });
		});
		const result = await mutations.pasteEntries(
			'dest',
			'cut',
			[
				{ rel: 'src/a.ts', isDir: false },
				{ rel: 'src/b.ts', isDir: false },
			],
			{}
		);
		expect(result.ok).toBe(false);
		expect(result.moved).toEqual(['dest/a.ts']);
		expect(result.copied).toEqual([]);
		expect(result.failed).toEqual(['src/b.ts']);
		expect((await undoExplorerAction()).status).toBe('done');
		// 逆动作只移回已完成的 a.ts
		expect(lastCallArgs(invoke, 'fs:moveEntry')).toEqual(['dest/a.ts', 'src', 'a.ts']);
	});

	it('新建条目：撤销删除、重做重建', async () => {
		const { mutations, invoke } = makeMutations((channel) => {
			if (channel === 'fs:createEntry') {
				return Promise.resolve({ ok: true });
			}
			if (channel === 'fs:removeEntry') {
				return Promise.resolve({ ok: true });
			}
			return Promise.resolve({ ok: true });
		});
		expect(await mutations.createEntry('src', 'new.ts', 'file')).toBe(true);
		expect((await undoExplorerAction()).status).toBe('done');
		expect(lastCallArgs(invoke, 'fs:removeEntry')).toEqual(['src/new.ts']);
		expect((await redoExplorerAction()).status).toBe('done');
		expect(lastCallArgs(invoke, 'fs:createEntry')).toEqual(['src/new.ts', 'file']);
	});

	it('重命名：撤销改回原名', async () => {
		const { mutations, invoke } = makeMutations((channel) => {
			if (channel === 'fs:renameEntry') {
				return Promise.resolve({ ok: true, newRel: 'src/a2.ts' });
			}
			return Promise.resolve({ ok: true });
		});
		expect(await mutations.rename('src/a.ts', false, 'a2.ts')).toBe(true);
		expect((await undoExplorerAction()).status).toBe('done');
		expect(lastCallArgs(invoke, 'fs:renameEntry')).toEqual(['src/a2.ts', 'a.ts']);
	});

	it('移动：撤销移回原目录原名，重做再移动到目标', async () => {
		const { mutations, invoke } = makeMutations((channel, ...args) => {
			if (channel === 'fs:listDir') {
				return Promise.resolve({ ok: true, entries: [] });
			}
			if (channel === 'fs:moveEntry') {
				return Promise.resolve({ ok: true, rel: `dest/${String(args[2])}` });
			}
			return Promise.resolve({ ok: true });
		});
		expect(await mutations.moveEntries('dest', [{ rel: 'src/a.ts', isDir: false }])).toBe(true);
		expect((await undoExplorerAction()).status).toBe('done');
		expect(lastCallArgs(invoke, 'fs:moveEntry')).toEqual(['dest/a.ts', 'src', 'a.ts']);
		expect((await redoExplorerAction()).status).toBe('done');
		expect(lastCallArgs(invoke, 'fs:moveEntry')).toEqual(['src/a.ts', 'dest', 'a.ts']);
	});

	it('仓外导入：全部成功记录撤销；有跳过项不记录', async () => {
		/** 导入返回体（按用例切换） */
		let importResult: unknown = { ok: true, imported: [{ name: 'x.ts', rel: 'dest/x.ts' }], skipped: [] };
		const { mutations } = makeMutations((channel) => {
			if (channel === 'fs:importEntries') {
				return Promise.resolve(importResult);
			}
			return Promise.resolve({ ok: true });
		});
		expect(await mutations.importEntries('dest', ['C:/ext/x.ts'])).toBe(true);
		expect(peekExplorerUndoEntry()).not.toBeNull();
		// 部分跳过视为部分失败，不写入撤销日志
		importResult = {
			ok: true,
			imported: [{ name: 'y.ts', rel: 'dest/y.ts' }],
			skipped: [{ name: 'z.ts', reason: 'name-conflict' }],
		};
		clearExplorerUndoJournal();
		expect(await mutations.importEntries('dest', ['C:/ext/y.ts', 'C:/ext/z.ts'])).toBe(true);
		expect(peekExplorerUndoEntry()).toBeNull();
	});

	it('移到回收站/永久删除：不记录撤销', async () => {
		const { mutations } = makeMutations(() => Promise.resolve({ ok: true }));
		expect(await mutations.trashEntries(['a.ts'])).toBe(true);
		expect(peekExplorerUndoEntry()).toBeNull();
		expect(await mutations.deletePermanentEntries(['b.ts'])).toBe(true);
		expect(peekExplorerUndoEntry()).toBeNull();
	});
});
