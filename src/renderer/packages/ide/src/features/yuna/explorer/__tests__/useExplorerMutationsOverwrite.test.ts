/**
 * useExplorerMutations 覆盖导入与只读门禁单测：
 * 覆盖白名单透传、覆盖项不写撤销、剪切源只读拦截、复制只读源放行。
 */

import {
	createExplorerMutations,
	type CreateExplorerMutationsParams,
} from '../../../../../../agent-chat/src/hooks/useExplorerMutations';
import type { ExplorerImportOptions } from '../../../../../../agent-chat/src/explorer/types';
import { clearExplorerUndoJournal, peekExplorerUndoEntry, undoExplorerAction } from '../../../../../../agent-chat/src/explorer/explorerUndoJournal';

/** 通道桩实现 */
type InvokeImpl = (channel: string, ...args: unknown[]) => Promise<unknown>;

/** 构造写操作集（主根；fs 通道由 invokeImpl 决定） */
function makeMutations(invokeImpl: InvokeImpl, over: Partial<CreateExplorerMutationsParams> = {}) {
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
		...over,
	};
	return { mutations: createExplorerMutations(params), invoke, params };
}

/** 按通道查找调用参数（取最后一次） */
function lastCallArgs(invoke: jest.Mock, channel: string): unknown[] | null {
	for (let index = invoke.mock.calls.length - 1; index >= 0; index -= 1) {
		const call = invoke.mock.calls[index] as unknown[];
		if (call[0] === channel) {
			return call.slice(1);
		}
	}
	return null;
}

beforeEach(() => {
	clearExplorerUndoJournal();
});

describe('importEntries 覆盖白名单', () => {
	it('仅把确认白名单传给主进程，不再整批 overwrite', async () => {
		const { mutations, invoke } = makeMutations((channel) => {
			if (channel === 'fs:importEntries') {
				return Promise.resolve({ ok: true, imported: [{ name: 'a.ts', rel: 'dir/a.ts' }], skipped: [] });
			}
			return Promise.resolve({ ok: true });
		});
		/** 导入选项（覆盖白名单为扩展字段） */
		const options: ExplorerImportOptions = { overwriteNames: ['a.ts'] };
		expect(await mutations.importEntries('dir', ['C:/ext/a.ts'], options)).toBe(true);
		/** 导入载荷 */
		const payload = lastCallArgs(invoke, 'fs:importEntries')?.[0] as Record<string, unknown>;
		expect(payload.overwriteNames).toEqual(['a.ts']);
		expect(payload.overwrite).toBeUndefined();
	});

	it('发生覆盖替换的条目不计入撤销日志，纯新增条目仍可撤销', async () => {
		const { mutations, invoke } = makeMutations((channel) => {
			if (channel === 'fs:importEntries') {
				return Promise.resolve({
					ok: true,
					imported: [
						{ name: 'a.ts', rel: 'dir/a.ts', overwritten: true },
						{ name: 'b.ts', rel: 'dir/b.ts' },
					],
					skipped: [],
				});
			}
			return Promise.resolve({ ok: true });
		});
		expect(
			await mutations.importEntries('dir', ['C:/ext/a.ts', 'C:/ext/b.ts'], {
				overwriteNames: ['a.ts'],
			} as ExplorerImportOptions),
		).toBe(true);
		expect(peekExplorerUndoEntry()).not.toBeNull();
		expect((await undoExplorerAction()).status).toBe('done');
		// info 撤销只删除纯新增条目，覆盖结果保留
		expect(lastCallArgs(invoke, 'fs:removeEntry')).toEqual(['dir/b.ts']);
	});

	it('全部为覆盖替换时不写入撤销日志', async () => {
		const { mutations } = makeMutations((channel) => {
			if (channel === 'fs:importEntries') {
				return Promise.resolve({
					ok: true,
					imported: [{ name: 'a.ts', rel: 'dir/a.ts', overwritten: true }],
					skipped: [],
				});
			}
			return Promise.resolve({ ok: true });
		});
		expect(
			await mutations.importEntries('dir', ['C:/ext/a.ts'], {
				overwriteNames: ['a.ts'],
			} as ExplorerImportOptions),
		).toBe(true);
		expect(peekExplorerUndoEntry()).toBeNull();
	});
});

describe('只读门禁（cut 校验源侧 / copy 放行只读源）', () => {
	/** 只读 glob 配置（vendor 目录只读） */
	const readonlyGlobs = { include: ['vendor'], exclude: [] };

	it('剪切只读源：拒绝并返回 source-readonly', async () => {
		const { mutations, invoke } = makeMutations(() => Promise.resolve({ ok: true }), { readonlyGlobs });
		const result = await mutations.pasteEntries('dest', 'cut', [{ rel: 'vendor/a.ts', isDir: false }], {});
		expect(result.ok).toBe(false);
		expect(result.errorCode).toBe('source-readonly');
		expect(lastCallArgs(invoke, 'fs:moveEntry')).toBeNull();
	});

	it('只读目录后代剪切：按祖先命中拦截', async () => {
		const { mutations } = makeMutations(() => Promise.resolve({ ok: true }), { readonlyGlobs });
		const result = await mutations.pasteEntries('dest', 'cut', [{ rel: 'vendor/lib/a.ts', isDir: false }], {});
		expect(result.errorCode).toBe('source-readonly');
	});

	it('复制只读源：允许放行并完成复制', async () => {
		const { mutations, invoke } = makeMutations(
			(channel) => {
				if (channel === 'fs:listDir') {
					return Promise.resolve({ ok: true, entries: [] });
				}
				if (channel === 'fs:copyEntry') {
					return Promise.resolve({ ok: true, rel: 'dest/a.ts' });
				}
				return Promise.resolve({ ok: true });
			},
			{ readonlyGlobs },
		);
		const result = await mutations.pasteEntries('dest', 'copy', [{ rel: 'vendor/a.ts', isDir: false }], {});
		expect(result.ok).toBe(true);
		expect(result.copied).toEqual(['dest/a.ts']);
		expect(lastCallArgs(invoke, 'fs:copyEntry')).not.toBeNull();
	});

	it('只读目标目录：剪切与复制都拒绝', async () => {
		const { mutations } = makeMutations(() => Promise.resolve({ ok: true }), { readonlyGlobs });
		const cutResult = await mutations.pasteEntries('vendor', 'cut', [{ rel: 'a.ts', isDir: false }], {});
		expect(cutResult.errorCode).toBe('path-readonly');
		const copyResult = await mutations.pasteEntries('vendor', 'copy', [{ rel: 'a.ts', isDir: false }], {});
		expect(copyResult.errorCode).toBe('path-readonly');
	});
});

describe('逐项删除结果', () => {
	it('trashEntriesDetailed 分别返回成功项与失败项，成功项同步移除标签', async () => {
		/** 删除调用计数 */
		let trashCount = 0;
		const { mutations } = makeMutations((channel) => {
			if (channel === 'fs:trashEntry') {
				trashCount += 1;
				return Promise.resolve(trashCount === 1 ? { ok: true } : { ok: false, error: 'EBUSY' });
			}
			return Promise.resolve({ ok: true });
		});
		const result = await mutations.trashEntriesDetailed(['a.ts', 'b.ts']);
		expect(result.ok).toBe(false);
		expect(result.succeeded).toEqual(['a.ts']);
		expect(result.failed).toEqual(['b.ts']);
		expect(result.errorCode).toBe('EBUSY');
	});

	it('trashEntries 布尔入口按逐项结果收敛', async () => {
		const { mutations } = makeMutations(() => Promise.resolve({ ok: true }));
		expect(await mutations.trashEntries(['a.ts'])).toBe(true);
	});

	it('deletePermanentDetailed 返回逐项失败明细', async () => {
		/** 删除调用计数 */
		let removeCount = 0;
		const { mutations } = makeMutations((channel) => {
			if (channel === 'fs:removeEntry') {
				removeCount += 1;
				return Promise.resolve(removeCount === 1 ? { ok: false, error: 'EPERM' } : { ok: true });
			}
			return Promise.resolve({ ok: true });
		});
		const result = await mutations.deletePermanentDetailed(['a.ts', 'b.ts']);
		expect(result.ok).toBe(false);
		expect(result.succeeded).toEqual(['b.ts']);
		expect(result.failed).toEqual(['a.ts']);
	});
});
