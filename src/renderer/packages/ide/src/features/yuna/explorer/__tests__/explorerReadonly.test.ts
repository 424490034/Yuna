/**
 * explorerReadonly 单测 — files.readonlyInclude / files.readonlyExclude 判定语义。
 */

import { createReadonlyRelChecker, hasReadonlyGlobs, isReadonlyByGlobs } from '../explorerReadonly';

describe('isReadonlyByGlobs', () => {
	it('include 为空时不启用只读', () => {
		expect(isReadonlyByGlobs('src/a.ts', false, { include: [], exclude: [] })).toBe(false);
	});

	it('命中 include 且未命中 exclude 时只读', () => {
		expect(isReadonlyByGlobs('vendor/lib.ts', false, { include: ['vendor/**'], exclude: [] })).toBe(true);
	});

	it('exclude 命中时豁免只读', () => {
		expect(
			isReadonlyByGlobs('vendor/editable.ts', false, {
				include: ['vendor/**'],
				exclude: ['vendor/editable.ts'],
			}),
		).toBe(false);
	});

	it('未命中 include 时不只读', () => {
		expect(isReadonlyByGlobs('src/a.ts', false, { include: ['vendor/**'], exclude: [] })).toBe(false);
	});

	it('祖先目录命中 include：其后代同样只读', () => {
		expect(isReadonlyByGlobs('vendor/lib/deep/a.ts', false, { include: ['vendor'], exclude: [] })).toBe(true);
		expect(isReadonlyByGlobs('vendor/lib', true, { include: ['vendor'], exclude: [] })).toBe(true);
	});

	it('祖先目录命中 exclude：其后代豁免只读', () => {
		expect(
			isReadonlyByGlobs('vendor/editable/deep/a.ts', false, {
				include: ['vendor'],
				exclude: ['vendor/editable'],
			}),
		).toBe(false);
	});

	it('根路径不参与只读判定', () => {
		expect(isReadonlyByGlobs('', true, { include: ['**'], exclude: [] })).toBe(false);
	});

	it('反斜杠路径与首尾斜杠按同一规则归一', () => {
		expect(isReadonlyByGlobs('\\vendor\\lib\\a.ts', false, { include: ['vendor'], exclude: [] })).toBe(true);
		expect(isReadonlyByGlobs('/vendor/lib/a.ts', false, { include: ['vendor'], exclude: [] })).toBe(true);
	});
});

describe('createReadonlyRelChecker', () => {
	it('返回可复用的相对路径判定函数（缺省按文件判定）', () => {
		const check = createReadonlyRelChecker({ include: ['vendor'], exclude: ['vendor/editable'] });
		expect(check('vendor/a.ts')).toBe(true);
		expect(check('vendor/editable/a.ts')).toBe(false);
		expect(check('src/a.ts')).toBe(false);
	});

	it('include 为空时一律放行', () => {
		const check = createReadonlyRelChecker({ include: [], exclude: [] });
		expect(check('vendor/a.ts', true)).toBe(false);
	});
});

describe('hasReadonlyGlobs', () => {
	it('include 非空表示启用', () => {
		expect(hasReadonlyGlobs({ include: ['**/*.lock'], exclude: [] })).toBe(true);
		expect(hasReadonlyGlobs({ include: [], exclude: [] })).toBe(false);
	});
});
