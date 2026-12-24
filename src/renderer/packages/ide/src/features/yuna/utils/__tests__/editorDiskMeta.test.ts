/**
 * editorDiskMeta 测试 — 元信息键映射、登记/读取/清除与 mtime+size 短路判定。
 */

import {
	clearAllEditorDiskMetas,
	clearEditorDiskMeta,
	editorDiskMetaKey,
	getEditorDiskMeta,
	isDiskUnchangedSince,
	setEditorDiskMeta,
	type EditorDiskMeta,
} from '../../../../../../agent-chat/src/utils/editorDiskMeta';

/** 构造磁盘元信息 */
function meta(overrides: Partial<EditorDiskMeta> = {}): EditorDiskMeta {
	return { encoding: 'utf8', lineEndings: 'LF', size: 10, mtimeMs: 1000, ...overrides };
}

beforeEach(() => {
	clearAllEditorDiskMetas();
});

describe('editorDiskMetaKey', () => {
	it('主项目按根 + 相对路径生成 tab 标识', () => {
		expect(editorDiskMetaKey('src/a.ts')).toBe('tab:src/a.ts');
		expect(editorDiskMetaKey('src/a.ts', 'main')).toBe('tab:src/a.ts');
	});

	it('参考项目按 rootKey 隔离', () => {
		expect(editorDiskMetaKey('src/a.ts', 'refroot')).toBe('tab:ref:refroot:src/a.ts');
	});

	it('外部文件按绝对路径生成 ext 标识', () => {
		expect(editorDiskMetaKey('D:/outside/a.ts', 'ext')).toBe('tab:ext:D:/outside/a.ts');
	});
});

describe('元信息登记', () => {
	it('登记后可读取，清除后为空', () => {
		setEditorDiskMeta('tab:a', meta());
		expect(getEditorDiskMeta('tab:a')).toMatchObject({ encoding: 'utf8', size: 10, mtimeMs: 1000 });
		clearEditorDiskMeta('tab:a');
		expect(getEditorDiskMeta('tab:a')).toBeUndefined();
	});

	it('空键不写入（避免污染默认键）', () => {
		setEditorDiskMeta('', meta());
		expect(getEditorDiskMeta('')).toBeUndefined();
	});
});

describe('isDiskUnchangedSince', () => {
	it('size 与 mtimeMs 同时相等判定未变化', () => {
		expect(isDiskUnchangedSince(meta(), { size: 10, mtimeMs: 1000 })).toBe(true);
	});

	it('size 或 mtimeMs 任一不同判定已变化', () => {
		expect(isDiskUnchangedSince(meta(), { size: 11, mtimeMs: 1000 })).toBe(false);
		expect(isDiskUnchangedSince(meta(), { size: 10, mtimeMs: 1001 })).toBe(false);
	});

	it('缺基线或缺元信息时无法确认（返回 false，促发整读兜底）', () => {
		expect(isDiskUnchangedSince(undefined, { size: 10, mtimeMs: 1000 })).toBe(false);
		expect(isDiskUnchangedSince(meta(), undefined)).toBe(false);
		expect(isDiskUnchangedSince(meta(), { size: undefined, mtimeMs: 1000 })).toBe(false);
	});
});
