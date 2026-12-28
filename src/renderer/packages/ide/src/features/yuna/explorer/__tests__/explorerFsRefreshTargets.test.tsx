/**
 * explorerFsRefreshTargets 单测 — 变更路径 → 受影响目录折算：
 * 根恒在首位、文件父目录链、目录自身+父链、反斜杠归一、空串跳过、去重。
 */

import { dirsAffectedByPaths } from '../../../../../../agent-chat/src/explorer/explorerFsRefreshTargets';

describe('dirsAffectedByPaths', () => {
	it('单文件变更：根 + 逐级父目录链（含完整路径，explorer 侧按目录过滤）', () => {
		const targets = dirsAffectedByPaths('rk', ['src/deep/a.ts']);
		expect(targets.map((t) => t.rel)).toEqual(['', 'src', 'src/deep', 'src/deep/a.ts']);
	});

	it('目录变更：含目录自身与父链', () => {
		const targets = dirsAffectedByPaths('rk', ['src/newdir']);
		expect(targets.map((t) => t.rel)).toEqual(['', 'src', 'src/newdir']);
	});

	it('反斜杠归一为正斜杠', () => {
		const targets = dirsAffectedByPaths('rk', ['src\\sub\\b.ts']);
		expect(targets.map((t) => t.rel)).toEqual(['', 'src', 'src/sub', 'src/sub/b.ts']);
	});

	it('空串与纯斜杠段跳过；多路径去重且根唯一', () => {
		const targets = dirsAffectedByPaths('rk', ['', '///', 'src/a.ts', 'src']);
		expect(targets.filter((t) => t.rel === '').length).toBe(1);
		expect(targets.map((t) => t.rel)).toEqual(['', 'src', 'src/a.ts']);
	});
});
