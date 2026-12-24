/**
 * saveFileCore 测试 — 写盘透传读盘编码/行尾、写后刷新基线与元信息、失败不更新基线。
 */

import { saveFileCore } from '../../../../../../agent-chat/src/explorer/utils/saveFileCore';
import { clearAllEditorDiskBaselines, getEditorDiskBaseline } from '../../../../../../agent-chat/src/utils/editorDiskBaseline';
import {
	clearAllEditorDiskMetas,
	getEditorDiskMeta,
	setEditorDiskMeta,
} from '../../../../../../agent-chat/src/utils/editorDiskMeta';

/** 记录调用参数的 shell mock（fs:writeFile 返回可配置响应） */
function makeShell(response: Record<string, unknown>) {
	const invoke = jest.fn(async () => response);
	return { shell: { invoke } as unknown as NonNullable<Window['yunaShell']>, invoke };
}

beforeEach(() => {
	clearAllEditorDiskMetas();
	clearAllEditorDiskBaselines();
});

describe('saveFileCore', () => {
	it('透传读盘登记的编码与行尾，写后按响应刷新基线与元信息', async () => {
		setEditorDiskMeta('tab:t1', { encoding: 'gb18030', lineEndings: 'CRLF', size: 1, mtimeMs: 1 });
		const { shell, invoke } = makeShell({
			ok: true,
			encoding: 'gb18030',
			lineEndings: 'CRLF',
			size: 7,
			mtimeMs: 2000,
		});
		const onSaved = jest.fn();
		const result = await saveFileCore({
			shell,
			filePath: 'src/a.ts',
			content: '第一行\n第二行',
			rootKey: undefined,
			baselineKey: 'tab:t1',
			onSaved,
		});
		expect(result).toEqual({ ok: true });
		expect(onSaved).toHaveBeenCalledTimes(1);
		const call = invoke.mock.calls[0] as unknown[];
		expect(call[0]).toBe('fs:writeFile');
		expect(call[1]).toBe('src/a.ts');
		expect(call[2]).toBe('第一行\n第二行');
		expect(call[3]).toBe('gb18030');
		expect(call[4]).toMatchObject({ lineEndings: 'CRLF' });
		expect(getEditorDiskBaseline('tab:t1')).toBe('第一行\n第二行');
		expect(getEditorDiskMeta('tab:t1')).toMatchObject({
			encoding: 'gb18030',
			lineEndings: 'CRLF',
			size: 7,
			mtimeMs: 2000,
		});
	});

	it('显式编码/行尾覆盖登记值', async () => {
		setEditorDiskMeta('tab:t1', { encoding: 'gb18030', lineEndings: 'CRLF', size: 1, mtimeMs: 1 });
		const { shell, invoke } = makeShell({ ok: true });
		await saveFileCore({
			shell,
			filePath: 'src/a.ts',
			content: 'x',
			baselineKey: 'tab:t1',
			encoding: 'utf16le',
			lineEndings: 'LF',
		});
		const call = invoke.mock.calls[0] as unknown[];
		expect(call[3]).toBe('utf16le');
		expect(call[4]).toMatchObject({ lineEndings: 'LF' });
	});

	it('无登记元信息时不追加行尾、编码交主进程嗅探（空串）', async () => {
		const { shell, invoke } = makeShell({ ok: true });
		await saveFileCore({ shell, filePath: 'src/a.ts', content: 'x', baselineKey: 'tab:t1' });
		const call = invoke.mock.calls[0] as unknown[];
		expect(call[3]).toBe('');
		expect((call[4] as { lineEndings?: string }).lineEndings).toBeUndefined();
	});

	it('写盘失败回传错误且不更新基线与元信息', async () => {
		setEditorDiskMeta('tab:t1', { encoding: 'utf8', lineEndings: 'LF', size: 1, mtimeMs: 1 });
		const { shell } = makeShell({ ok: false, error: 'disk-full' });
		const onWriteError = jest.fn();
		const onSaved = jest.fn();
		const result = await saveFileCore({
			shell,
			filePath: 'src/a.ts',
			content: 'new',
			baselineKey: 'tab:t1',
			onSaved,
			onWriteError,
		});
		expect(result).toEqual({ ok: false, error: 'disk-full' });
		expect(onWriteError).toHaveBeenCalledWith('disk-full');
		expect(onSaved).not.toHaveBeenCalled();
		expect(getEditorDiskBaseline('tab:t1')).toBeUndefined();
		expect(getEditorDiskMeta('tab:t1')).toMatchObject({ size: 1, mtimeMs: 1 });
	});
});
