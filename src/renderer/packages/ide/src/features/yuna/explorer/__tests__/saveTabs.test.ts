/**
 * saveTabs 测试 — 批量保存链路：逐 tab 写盘、失败保持脏态计数、git 刷新一次、无通道短路返回。
 */

import { saveTabs } from '../utils/saveTabs';
import { getEditorDiskBaseline, setEditorDiskBaseline } from '../../../../../../agent-chat/src/utils/editorDiskBaseline';
import type { EditorTab } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';

/** 构造待保存 tab（可覆写字段） */
function makeTab(id: string, overrides: Partial<EditorTab> = {}): EditorTab {
	return {
		id,
		filePath: `src/${id}.ts`,
		dirty: true,
		...overrides,
	};
}

/** 构造 shell mock（fs:writeFile 按路径映射结果） */
function makeShell(results: Record<string, { ok: boolean; error?: string }>) {
	return {
		invoke: jest.fn(async (channel: string, filePath: string) => {
			if (channel !== 'fs:writeFile') {
				throw new Error(`unexpected channel: ${channel}`);
			}
			const r = results[filePath] ?? { ok: true };
			return r.ok ? { ok: true } : { ok: false, error: r.error };
		}),
	} as unknown as NonNullable<Window['yunaShell']>;
}

describe('saveTabs', () => {
	it('全部写盘成功：计数、登记基线与保存回调、git 刷新一次', async () => {
		const shell = makeShell({});
		const onTabSaved = jest.fn();
		const refreshGit = jest.fn();
		setEditorDiskBaseline('t1', 'old');
		const result = await saveTabs(
			shell,
			[makeTab('t1'), makeTab('t2')],
			() => 'content',
			{ onTabSaved, refreshGit },
		);
		expect(result).toEqual({ saved: 2, failed: 0 });
		expect(shell.invoke).toHaveBeenCalledTimes(2);
		expect(onTabSaved).toHaveBeenCalledWith('t1');
		expect(onTabSaved).toHaveBeenCalledWith('t2');
		expect(refreshGit).toHaveBeenCalledTimes(1);
	});

	it('写盘失败的 tab 保持脏态计数，不中断其余 tab', async () => {
		const shell = makeShell({ 'src/t1.ts': { ok: false, error: 'disk-full' } });
		const onTabSaved = jest.fn();
		const onWriteError = jest.fn();
		const result = await saveTabs(
			shell,
			[makeTab('t1'), makeTab('t2')],
			() => 'content',
			{ onTabSaved, onWriteError, refreshGit: jest.fn() },
		);
		expect(result).toEqual({ saved: 1, failed: 1 });
		expect(onTabSaved).not.toHaveBeenCalledWith('t1');
		expect(onTabSaved).toHaveBeenCalledWith('t2');
		expect(onWriteError).toHaveBeenCalledWith('disk-full');
	});

	it('无通道 / 空列表直接返回空结果（不刷新 git）', async () => {
		const invoke = jest.fn();
		const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
		const refreshGit = jest.fn();
		expect(await saveTabs(undefined, [makeTab('t1')], () => 'c', { refreshGit })).toEqual({ saved: 0, failed: 0 });
		expect(await saveTabs(shell, [], () => 'c', { refreshGit })).toEqual({ saved: 0, failed: 0 });
		expect(refreshGit).not.toHaveBeenCalled();
		expect(invoke).not.toHaveBeenCalled();
	});

	it('全部失败时不刷新 git', async () => {
		const shell = makeShell({ 'src/t1.ts': { ok: false, error: 'x' } });
		const refreshGit = jest.fn();
		const result = await saveTabs(shell, [makeTab('t1')], () => 'c', { refreshGit });
		expect(result).toEqual({ saved: 0, failed: 1 });
		expect(refreshGit).not.toHaveBeenCalled();
	});

	it('写盘内容与磁盘基线一致（保存后内容成为新基线）', async () => {
		const shell = makeShell({});
		await saveTabs(shell, [makeTab('t1')], () => 'new-content', {});
		expect(getEditorDiskBaseline('t1')).toBe('new-content');
	});
});
