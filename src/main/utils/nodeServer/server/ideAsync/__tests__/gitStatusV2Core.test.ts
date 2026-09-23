/**
 * gitStatusV2Core / stagingCore 单测：
 * - porcelain=v2 解析（普通/重命名/冲突/untracked/子目录映射/XY 分区）
 * - 行级暂存算法（修改/插入/删除/选区外保留/多块混排）
 */

import {
	parseGitStatusV2,
} from '../gitStatusV2Core';
import {
	applySelectedChanges,
	serializeLines,
	type LineChangeLike,
} from '../stagingCore';

describe('parseGitStatusV2', () => {
	const root = '/ws/repo';
	const topLevel = '/ws/repo';

	it('解析普通修改/暂存/未跟踪并正确分区', () => {
		const stdout = [
			'1 .M N... 100644 100644 100644 abc def src/a.ts',
			'1 MM N... 100644 100644 100644 abc def src/b.ts',
			'1 M. N... 100644 100644 100644 abc def src/c.ts',
			'? notes.txt',
		].join('\n');
		const r = parseGitStatusV2(stdout, root, topLevel);
		expect(r.changedPaths).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts', 'notes.txt']);
		expect(r.stagedRels).toEqual(['src/b.ts', 'src/c.ts']);
		expect(r.unstagedRels).toEqual(['src/a.ts', 'src/b.ts', 'notes.txt']);
		expect(r.conflictRels).toEqual([]);
		expect(r.pathStatus['src/b.ts']).toEqual({ xy: 'MM', label: 'M' });
		expect(r.pathStatus['notes.txt']).toEqual({ xy: '??', label: 'U' });
		expect(r.lines).toContain('?? notes.txt');
	});

	it('解析重命名条目（路径 TAB 分隔：path=新路径，origPath=旧路径）', () => {
		const stdout = '2 R. N... 100644 100644 100644 abc def R100 new.txt\told.txt';
		const r = parseGitStatusV2(stdout, root, topLevel);
		expect(r.changedPaths).toEqual(['new.txt']);
		expect(r.stagedRels).toEqual(['new.txt']);
		const entry = r.entries[0];
		expect(entry?.renamedFrom).toBe('old.txt');
		expect(entry?.label).toBe('R');
	});

	it('解析冲突行（u 前缀 → UU 并同时入 staged/unstaged/conflict）', () => {
		const stdout = 'u UU N... 000000 000000 000000 000 000 000 conflict.txt';
		const r = parseGitStatusV2(stdout, root, topLevel);
		expect(r.conflictRels).toEqual(['conflict.txt']);
		expect(r.stagedRels).toEqual(['conflict.txt']);
		expect(r.unstagedRels).toEqual(['conflict.txt']);
		expect(r.pathStatus['conflict.txt']?.xy).toBe('UU');
	});

	it('子目录工作区映射：repo 相对路径转为工作区相对路径，越界跳过', () => {
		const stdout = [
			'1 .M N... 100644 100644 100644 abc def sub/inner/a.ts',
			'1 .M N... 100644 100644 100644 abc def outside/b.ts',
		].join('\n');
		const r = parseGitStatusV2(stdout, '/ws/repo/sub', '/ws/repo');
		expect(r.changedPaths).toEqual(['inner/a.ts']);
	});

	it('branch 元数据行（# 前缀）与空行跳过', () => {
		const stdout = '# branch.oid abc\n# branch.head main\n\n1 .M N... 100644 100644 100644 a b x.ts\n';
		const r = parseGitStatusV2(stdout, root, topLevel);
		expect(r.changedPaths).toEqual(['x.ts']);
	});
});

describe('applySelectedChanges（行级暂存算法）', () => {
	const original = ['h1', 'h2', 'h3', 'h4', 'h5'];
	const modified = ['h1', 'H2x', 'H3x', 'h4', 'h5'];
	// original[2..3]（h2,h3）→ modified[2..3]（H2x,H3x）：一个替换 change
	const replaceChange: LineChangeLike = {
		originalStart: 2,
		originalLength: 2,
		modifiedStart: 2,
		modifiedLength: 2,
	};

	it('选区命中：original 应用选中修改', () => {
		const out = applySelectedChanges(original, modified, [replaceChange], {
			start: 2,
			end: 3,
		});
		expect(out).toEqual(['h1', 'H2x', 'H3x', 'h4', 'h5']);
	});

	it('选区未命中：original 原样保留', () => {
		const out = applySelectedChanges(original, modified, [replaceChange], {
			start: 5,
			end: 5,
		});
		expect(out).toEqual(original);
	});

	it('纯插入块命中：内容插入且 original 其余行保留', () => {
		const modified2 = ['h1', 'new1', 'new2', 'h2', 'h3', 'h4', 'h5'];
		const insertChange: LineChangeLike = {
			originalStart: 2,
			originalLength: 0,
			modifiedStart: 2,
			modifiedLength: 2,
		};
		const out = applySelectedChanges(original, modified2, [insertChange], {
			start: 2,
			end: 3,
		});
		expect(out).toEqual(['h1', 'new1', 'new2', 'h2', 'h3', 'h4', 'h5']);
	});

	it('纯删除块以插入点命中：original 对应行移除', () => {
		const modified2 = ['h1', 'h4', 'h5'];
		const deleteChange: LineChangeLike = {
			originalStart: 2,
			originalLength: 2,
			modifiedStart: 2,
			modifiedLength: 0,
		};
		const out = applySelectedChanges(original, modified2, [deleteChange], {
			start: 2,
			end: 2,
		});
		expect(out).toEqual(['h1', 'h4', 'h5']);
	});

	it('多块混排：仅命中块应用，未命中块保留', () => {
		const modified2 = ['A1', 'A2', 'h3', 'B4', 'h5'];
		const changes: LineChangeLike[] = [
			{ originalStart: 1, originalLength: 1, modifiedStart: 1, modifiedLength: 2 },
			{ originalStart: 4, originalLength: 1, modifiedStart: 4, modifiedLength: 1 },
		];
		const out = applySelectedChanges(original, modified2, changes, {
			start: 4,
			end: 4,
		});
		expect(out).toEqual(['h1', 'h2', 'h3', 'B4', 'h5']);
	});

	it('serializeLines：默认补结尾换行', () => {
		expect(serializeLines(['a', 'b'])).toBe('a\nb\n');
		expect(serializeLines(['a', 'b'], false)).toBe('a\nb');
	});
});
