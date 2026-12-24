/**
 * gutter 断点纯逻辑单测：行集合切换 / 装饰类名 / 目标绝对路径解析 / 窗口标识读取。
 */

import {
	breakpointGlyphClassName,
	buildBreakpointBody,
	isRpcOk,
	readBreakpointList,
	readYunaWinId,
	resolveBreakpointAbsolutePath,
	toggleBreakpointLine,
} from '../breakpointGutterLogic';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';

/** 构造 folder 测试数据 */
function folder(rootKey: string, absPath: string, kind: YunaFolder['kind'] = 'reference'): YunaFolder {
	return { rootKey, absPath, name: rootKey, kind };
}

describe('toggleBreakpointLine', () => {
	it('新增行号并按升序返回', () => {
		expect(toggleBreakpointLine([10, 2], 5)).toEqual([2, 5, 10]);
	});

	it('已存在的行号被移除', () => {
		expect(toggleBreakpointLine([2, 5, 10], 5)).toEqual([2, 10]);
	});

	it('重复断点去重', () => {
		expect(toggleBreakpointLine([3, 3, 3], 7)).toEqual([3, 7]);
	});

	it('非法行号不改变集合', () => {
		expect(toggleBreakpointLine([1, 2], 0)).toEqual([1, 2]);
		expect(toggleBreakpointLine([1, 2], Number.NaN)).toEqual([1, 2]);
	});
});

describe('breakpointGlyphClassName', () => {
	it('已确认断点使用实心类名', () => {
		expect(breakpointGlyphClassName(true)).toBe('ref-editor-breakpoint-glyph');
	});

	it('待确认/未确认断点追加待确认类名', () => {
		expect(breakpointGlyphClassName(false)).toBe('ref-editor-breakpoint-glyph is-pending');
		expect(breakpointGlyphClassName(undefined)).toBe('ref-editor-breakpoint-glyph is-pending');
	});
});

describe('resolveBreakpointAbsolutePath', () => {
	const mainRoot = 'D:/work/main';

	it('主项目相对路径拼接主根绝对路径', () => {
		expect(
			resolveBreakpointAbsolutePath({ filePath: 'src/a.ts', mainRootAbs: mainRoot })
		).toBe('D:/work/main/src/a.ts');
	});

	it('主项目绝对路径换算后保持同一绝对路径', () => {
		expect(
			resolveBreakpointAbsolutePath({ filePath: 'd:\\WORK\\main\\src\\a.ts', mainRootAbs: mainRoot })
		).toBe('D:/work/main/src/a.ts');
	});

	it('参考项目相对路径拼接归属根绝对路径', () => {
		expect(
			resolveBreakpointAbsolutePath({
				filePath: 'pkg/x.ts',
				rootKey: 'ref-1',
				folders: [folder('ref-1', 'D:/code/ref')],
				mainRootAbs: mainRoot,
			})
		).toBe('D:/code/ref/pkg/x.ts');
	});

	it('工作区外绝对路径原样归一发送', () => {
		expect(
			resolveBreakpointAbsolutePath({
				filePath: 'E:\\other\\repo\\a.ts',
				mainRootAbs: mainRoot,
				folders: [folder('ref-1', 'D:/code/ref')],
			})
		).toBe('E:/other/repo/a.ts');
	});

	it('外部文件 tab 直接使用绝对路径', () => {
		expect(
			resolveBreakpointAbsolutePath({ filePath: 'E:\\ext\\b.ts', rootKey: 'ext' })
		).toBe('E:/ext/b.ts');
	});

	it('空路径返回 null', () => {
		expect(resolveBreakpointAbsolutePath({ filePath: '   ', mainRootAbs: mainRoot })).toBeNull();
	});

	it('缺少归属根绝对路径时返回 null', () => {
		expect(resolveBreakpointAbsolutePath({ filePath: 'src/a.ts', mainRootAbs: null })).toBeNull();
	});
});

describe('readYunaWinId', () => {
	it('从 URL query 读取窗口标识', () => {
		window.history.replaceState({}, '', '/?yunaWinId=win-1');
		expect(readYunaWinId()).toBe('win-1');
		window.history.replaceState({}, '', '/');
	});

	it('缺少窗口标识时返回空串', () => {
		window.history.replaceState({}, '', '/');
		expect(readYunaWinId()).toBe('');
	});
});

describe('buildBreakpointBody', () => {
	it('set 操作携带行号与窗口标识', () => {
		expect(
			buildBreakpointBody({ op: 'set', threadId: 'th-1', file: 'D:/w/a.ts', line: 7, yunaWinId: 'win-1' })
		).toEqual({ op: 'set', threadId: 'th-1', file: 'D:/w/a.ts', line: 7, yunaWinId: 'win-1' });
	});

	it('list 操作省略行号，窗口标识缺失时省略该字段', () => {
		expect(buildBreakpointBody({ op: 'list', threadId: 'th-1', file: 'D:/w/a.ts' })).toEqual({
			op: 'list',
			threadId: 'th-1',
			file: 'D:/w/a.ts',
		});
	});
});

describe('readBreakpointList / isRpcOk', () => {
	it('成功响应返回合法断点条目', () => {
		const data = {
			ok: true,
			breakpoints: [
				{ file: 'D:/w/a.ts', line: 3, verified: true },
				{ file: 'D:/w/a.ts', line: 5 },
			],
		};
		expect(readBreakpointList(data)).toEqual([
			{ file: 'D:/w/a.ts', line: 3, verified: true },
			{ file: 'D:/w/a.ts', line: 5 },
		]);
		expect(isRpcOk(data)).toBe(true);
	});

	it('失败或形状不符时返回 null', () => {
		expect(readBreakpointList({ ok: false })).toBeNull();
		expect(readBreakpointList({ ok: true, breakpoints: [{ file: 'x', line: 'bad' }] })).toEqual([]);
		expect(readBreakpointList(null)).toBeNull();
		expect(isRpcOk({ ok: false })).toBe(false);
		expect(isRpcOk(undefined)).toBe(false);
	});
});
