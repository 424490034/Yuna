/**
 * 写操作 RPC 只读 glob 透传测试：
 * 主树/参考树的写类通道必须携带同一份 readonlyGlobs，供主进程强制校验。
 */

import {
	createExplorerMutations,
	type CreateExplorerMutationsParams,
} from '../../../../../../agent-chat/src/hooks/useExplorerMutations';
import { clearExplorerUndoJournal } from '../../../../../../agent-chat/src/explorer/explorerUndoJournal';

/** 通道桩实现 */
type InvokeImpl = (channel: string, ...args: unknown[]) => Promise<unknown>;

/** 只读 glob 配置（vendor 目录只读） */
const readonlyGlobs = { include: ['vendor'], exclude: ['vendor/editable'] };

/** 构造写操作集（fs 通道由 invokeImpl 决定） */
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
	return { mutations: createExplorerMutations(params), invoke };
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

describe('写类通道透传只读 glob', () => {
	it('主树新建：options 携带 readonlyGlobs（无 rootKey）', async () => {
		const { mutations, invoke } = makeMutations(() => Promise.resolve({ ok: true }), { readonlyGlobs });
		await mutations.createEntry('src', 'a.ts', 'file');
		expect(lastCallArgs(invoke, 'fs:createEntry')).toEqual([
			'src/a.ts',
			'file',
			{ readonlyGlobs },
		]);
	});

	it('参考树重命名：options 同时携带 rootKey 与 readonlyGlobs', async () => {
		const { mutations, invoke } = makeMutations(() => Promise.resolve({ ok: true, newRel: 'b.ts' }), {
			readonlyGlobs,
			rootKey: '/ref',
			folders: [{ rootKey: '/ref', absPath: 'C:/ref', kind: 'reference', name: 'ref' }],
		});
		await mutations.rename('a.ts', false, 'b.ts');
		expect(lastCallArgs(invoke, 'fs:renameEntry')).toEqual([
			'a.ts',
			'b.ts',
			{ rootKey: '/ref', readonlyGlobs },
		]);
	});

	it('删除：options 携带 readonlyGlobs', async () => {
		const { mutations, invoke } = makeMutations(() => Promise.resolve({ ok: true }), { readonlyGlobs });
		await mutations.trashEntries(['a.ts']);
		expect(lastCallArgs(invoke, 'fs:trashEntry')).toEqual([
			'a.ts',
			{ readonlyGlobs },
		]);
	});

	it('复制粘贴：写通道携带 readonlyGlobs', async () => {
		const { mutations, invoke } = makeMutations((channel) => {
			if (channel === 'fs:listDir') {
				return Promise.resolve({ ok: true, entries: [] });
			}
			if (channel === 'fs:copyEntry') {
				return Promise.resolve({ ok: true, rel: 'dest/a.ts' });
			}
			return Promise.resolve({ ok: true });
		}, { readonlyGlobs });
		await mutations.pasteEntries('dest', 'copy', [{ rel: 'a.ts', isDir: false }], {});
		expect(lastCallArgs(invoke, 'fs:copyEntry')).toEqual([
			'a.ts',
			'dest',
			'a.ts',
			{ readonlyGlobs },
		]);
	});

	it('导入：载荷携带 readonlyGlobs', async () => {
		const { mutations, invoke } = makeMutations((channel) => {
			if (channel === 'fs:importEntries') {
				return Promise.resolve({ ok: true, imported: [{ name: 'a.ts', rel: 'src/a.ts' }], skipped: [] });
			}
			return Promise.resolve({ ok: true });
		}, { readonlyGlobs });
		await mutations.importEntries('src', ['C:/ext/a.ts']);
		/** 导入载荷 */
		const payload = lastCallArgs(invoke, 'fs:importEntries')?.[0] as Record<string, unknown>;
		expect(payload.readonlyGlobs).toEqual(readonlyGlobs);
	});

	it('未配置只读 glob：写通道 options 为空', async () => {
		const { mutations, invoke } = makeMutations(() => Promise.resolve({ ok: true }));
		await mutations.createEntry('src', 'a.ts', 'file');
		expect(lastCallArgs(invoke, 'fs:createEntry')).toEqual(['src/a.ts', 'file', undefined]);
	});
});
