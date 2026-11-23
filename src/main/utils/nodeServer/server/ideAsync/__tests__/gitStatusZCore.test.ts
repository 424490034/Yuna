/**
 * gitStatusZCore / stagingCore 单测：
 * - `git status -z -uall` 解析（普通/重命名/冲突/untracked/子目录映射/子模块目录条目/XY 分区）
 * - 行级暂存算法（修改/插入/删除/选区外保留/多块混排）
 */

import {
	buildGitStatusAggregateArgs,
	parseGitStatusAggregateZ,
	parseGitStatusBranchHeader,
	parseGitStatusZ,
} from '../gitStatusZCore';
import {
	applySelectedChanges,
	serializeLines,
	type LineChangeLike,
} from '../stagingCore';

describe('parseGitStatusZ', () => {
	const root = '/ws/repo';
	const topLevel = '/ws/repo';

	it('解析普通修改/暂存/未跟踪并正确分区（v1 空格语义）', () => {
		// ` M x`：工作区修改；`M  y`：暂存修改；`MM z`：双区修改；`?? notes`：仅 untracked
		const stdout = [' M x.txt', 'M  y.txt', 'MM z.txt', '?? notes.txt'].join('\0');
		const r = parseGitStatusZ(stdout, root, topLevel);
		expect(r.changedPaths).toEqual(['x.txt', 'y.txt', 'z.txt', 'notes.txt']);
		expect(r.stagedRels).toEqual(['y.txt', 'z.txt']);
		expect(r.unstagedRels).toEqual(['x.txt', 'z.txt']);
		expect(r.untrackedRels).toEqual(['notes.txt']);
		expect(r.conflictRels).toEqual([]);
		expect(r.pathStatus['z.txt']).toEqual({ xy: 'MM', label: 'M' });
		expect(r.pathStatus['notes.txt']).toEqual({ xy: '??', label: 'U' });
		expect(r.lines).toContain('?? notes.txt');
	});

	it('untracked 文件逐条枚举且不进 staged/unstaged', () => {
		const stdout = ['?? a.txt', '?? dir/b.txt'].join('\0');
		const r = parseGitStatusZ(stdout, root, topLevel);
		expect(r.untrackedRels).toEqual(['a.txt', 'dir/b.txt']);
		expect(r.stagedRels).toEqual([]);
		expect(r.unstagedRels).toEqual([]);
		expect(r.changedPaths).toEqual(['a.txt', 'dir/b.txt']);
		const a = r.entries[0];
		expect(a).toMatchObject({ rel: 'a.txt', xy: '??', label: 'U', untracked: true });
	});

	it('解析重命名条目（-z 两段：新路径在前，原路径在后）', () => {
		const stdout = 'R  new.txt\0old.txt\0';
		const r = parseGitStatusZ(stdout, root, topLevel);
		expect(r.changedPaths).toEqual(['new.txt']);
		expect(r.stagedRels).toEqual(['new.txt']);
		const entry = r.entries[0];
		expect(entry?.rel).toBe('new.txt');
		expect(entry?.renamedFrom).toBe('old.txt');
		expect(entry?.label).toBe('R');
	});

	it('解析冲突条目（UU/DD 仅入 conflictRels）', () => {
		const stdout = ['UU conflict.txt', 'DD both-deleted.txt'].join('\0');
		const r = parseGitStatusZ(stdout, root, topLevel);
		expect(r.conflictRels).toEqual(['conflict.txt', 'both-deleted.txt']);
		expect(r.stagedRels).toEqual([]);
		expect(r.unstagedRels).toEqual([]);
		expect(r.pathStatus['conflict.txt']).toEqual({ xy: 'UU', label: 'U' });
	});

	it('目录结尾带 / 的记录（嵌套仓库/submodule）剥离结尾 / 后保留为条目', () => {
		const stdout = ['?? subdir/', ' M tracked-file.txt'].join('\0');
		const r = parseGitStatusZ(stdout, root, topLevel);
		expect(r.untrackedRels).toEqual([]);
		expect(r.unstagedRels).toEqual(['subdir', 'tracked-file.txt']);
		expect(r.changedPaths).toEqual(['subdir', 'tracked-file.txt']);
		expect(r.pathStatus['subdir']).toEqual({ xy: '??', label: 'U' });
		expect(r.entries[0]).toMatchObject({
			rel: 'subdir',
			xy: '??',
			label: 'U',
			untracked: true,
			isSubmodule: true,
		});
	});

	it('已跟踪子模块变更按 XY 计入 staged/unstaged 并标记 isSubmodule', () => {
		const stdout = [' M modules/lib/', 'M  modules/tool/'].join('\0');
		const r = parseGitStatusZ(stdout, root, topLevel);
		expect(r.unstagedRels).toEqual(['modules/lib']);
		expect(r.stagedRels).toEqual(['modules/tool']);
		expect(r.changedPaths).toEqual(['modules/lib', 'modules/tool']);
		expect(r.entries.every((entry) => entry.isSubmodule === true)).toBe(true);
		expect(r.pathStatus['modules/tool']).toEqual({ xy: 'M ', label: 'M' });
	});

	it('子目录工作区映射：repo 相对路径转为工作区相对路径，越界跳过', () => {
		const stdout = [' M sub/inner/a.ts', ' M outside/b.ts'].join('\0');
		const r = parseGitStatusZ(stdout, '/ws/repo/sub', '/ws/repo');
		expect(r.changedPaths).toEqual(['inner/a.ts']);
		expect(r.stagedRels).toEqual([]);
		expect(r.unstagedRels).toEqual(['inner/a.ts']);
	});
});

describe('parseGitStatusBranchHeader / parseGitStatusAggregateZ', () => {
	const root = '/ws/repo';
	const topLevel = '/ws/repo';

	it('解析上游与领先/落后计数', () => {
		expect(parseGitStatusBranchHeader('## main...origin/main [ahead 1, behind 2]')).toEqual({
			branch: 'main',
			hasUpstream: true,
			ahead: 1,
			behind: 2,
		});
		expect(parseGitStatusBranchHeader('## main...origin/main [behind 3]')).toMatchObject({
			branch: 'main',
			hasUpstream: true,
			ahead: 0,
			behind: 3,
		});
	});

	it('兼容无上游 / detached / 未提交仓库', () => {
		expect(parseGitStatusBranchHeader('## main')).toEqual({
			branch: 'main',
			hasUpstream: false,
			ahead: 0,
			behind: 0,
		});
		expect(parseGitStatusBranchHeader('## HEAD (no branch)')).toMatchObject({
			branch: 'HEAD',
			hasUpstream: false,
		});
		expect(parseGitStatusBranchHeader('## No commits yet on master')).toMatchObject({
			branch: 'master',
			hasUpstream: false,
		});
	});

	it('剥离分支头后按 v1 记录解析条目', () => {
		const stdout = ['## main...origin/main [ahead 1]', 'M  a.txt', '?? b.txt'].join('\0');
		const r = parseGitStatusAggregateZ(stdout, root, topLevel);
		expect(r.branch).toBe('main');
		expect(r.ahead).toBe(1);
		expect(r.changedPaths).toEqual(['a.txt', 'b.txt']);
		expect(r.stagedRels).toEqual(['a.txt']);
		expect(r.untrackedRels).toEqual(['b.txt']);
	});

	it('无分支头时等价 parseGitStatusZ', () => {
		const stdout = [' M x.txt', '?? y.txt'].join('\0');
		const r = parseGitStatusAggregateZ(stdout, root, topLevel);
		expect(r.branch).toBe('');
		expect(r.changedPaths).toEqual(parseGitStatusZ(stdout, root, topLevel).changedPaths);
	});

	it('聚合参数在 status 后插入 --branch', () => {
		expect(buildGitStatusAggregateArgs()).toEqual(['status', '--branch', '-z', '-uall']);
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
