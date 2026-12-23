/**
 * nameValidation 单测 — 条目名校验（文案与文件树内联输入共用同一套规则）与重命名选段。
 */

import { renameSelectRange, validateEntryName } from '../../../../../../agent-chat/src/explorer/nameValidation';

describe('validateEntryName 名称校验（B5.5/B5.6）', () => {
	/** 既有名集合 */
	const existing = new Set(['a.ts', 'b']);

	beforeEach(() => {
		// 校验含 Windows 规则分支：统一注入 Windows UA 保证规则可达
		Object.defineProperty(window.navigator, 'userAgent', {
			value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
			configurable: true,
		});
	});

	it('空名 → 必须提供名称文案', () => {
		const result = validateEntryName('', existing, 'file');
		expect(result).toEqual({ ok: false, message: 'A file or folder name must be provided.' });
		// 纯空白等价空名
		const ws = validateEntryName('   ', existing, 'file');
		expect(ws).toEqual({ ok: false, message: 'A file or folder name must be provided.' });
	});

	it('含路径分隔符 a/b → 段级校验（VS Code 语义允许多级输入，段名合法即 ok）', () => {
		// 段级校验：按 split(/[\\/]/) 拆段后逐段校验，'/' 与 '\' 均为段分隔符
		expect(validateEntryName('a/b', existing, 'file')).toEqual({ ok: true });
		expect(validateEntryName('a\\b', existing, 'file')).toEqual({ ok: true });
		// 但段内非法字符仍拦截（分隔符出现在引号包裹的段内不会发生，单独段即单名）
		expect(validateEntryName('a:*b', existing, 'file').ok).toBe(false);
	});

	it('Windows 保留名 con.txt → 非法名文案', () => {
		const result = validateEntryName('con.txt', existing, 'file');
		expect(result.ok).toBe(false);
		expect(result.ok ? '' : result.message).toContain('is not valid as a file or folder name');
	});

	it('重名 → 已存在文案（含名字）', () => {
		const result = validateEntryName('a.ts', existing, 'file');
		expect(result.ok).toBe(false);
		expect(result.ok ? '' : result.message).toContain('a.ts');
		expect(result.ok ? '' : result.message).toContain('already exists at this location');
	});

	it('合法名 → ok（重名集合不含时）', () => {
		expect(validateEntryName('c.ts', existing, 'file')).toEqual({ ok: true });
		expect(validateEntryName('dir', existing, 'dir')).toEqual({ ok: true });
	});

	it('点号保留值 . 与 .. → 非法名文案', () => {
		expect(validateEntryName('.', existing, 'file').ok).toBe(false);
		expect(validateEntryName('..', existing, 'file').ok).toBe(false);
	});

	it('Windows 结尾点 file. → 非法名文案', () => {
		expect(validateEntryName('file.', existing, 'file').ok).toBe(false);
	});

	it('非法字符 < > : " | ? * → 非法名文案', () => {
		expect(validateEntryName('a<b', existing, 'file').ok).toBe(false);
		expect(validateEntryName('a:b', existing, 'file').ok).toBe(false);
		expect(validateEntryName('a*b', existing, 'file').ok).toBe(false);
	});

	it('超长名（>255）→ 非法名文案', () => {
		const long = 'x'.repeat(256);
		expect(validateEntryName(long, existing, 'file').ok).toBe(false);
	});
});

describe('renameSelectRange 重命名选段（B5.2/B5.3）', () => {
	it("'foo.ts'：base → {0,3}、ext → {4,6}", () => {
		expect(renameSelectRange('foo.ts', 'base')).toEqual({ start: 0, end: 3 });
		expect(renameSelectRange('foo.ts', 'ext')).toEqual({ start: 4, end: 6 });
	});

	it("'Makefile'（无扩展名）：两相全选 {0,8}", () => {
		expect(renameSelectRange('Makefile', 'base')).toEqual({ start: 0, end: 8 });
		expect(renameSelectRange('Makefile', 'ext')).toEqual({ start: 0, end: 8 });
	});

	it("'.gitignore'（dotfile）：视为全名主名段", () => {
		expect(renameSelectRange('.gitignore', 'base')).toEqual({ start: 0, end: 10 });
		expect(renameSelectRange('.gitignore', 'ext')).toEqual({ start: 0, end: 10 });
	});

	it("'a.b.c'：主名段到第一个？最后一个点（base → a.b 段、ext → c 段）", () => {
		// 主名段 = 最后一个点之前（a.b），扩展名 = 最后一个点之后（c）
		expect(renameSelectRange('a.b.c', 'base')).toEqual({ start: 0, end: 3 });
		expect(renameSelectRange('a.b.c', 'ext')).toEqual({ start: 4, end: 5 });
	});
});
