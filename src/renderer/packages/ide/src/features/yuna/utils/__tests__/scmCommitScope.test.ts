import { resolveCommitScope } from '../../../../../../agent-chat/src/utils/scmCommitScope';

/** 快捷构造：默认无冲突、非修补，仅需覆盖暂存/未暂存/未跟踪三态 */
function scopeOf(input: { staged?: string[]; unstaged?: string[]; untracked?: string[]; conflicts?: string[]; amend?: boolean }) {
	return resolveCommitScope({
		staged: input.staged ?? [],
		unstaged: input.unstaged ?? [],
		untracked: input.untracked ?? [],
		conflicts: input.conflicts ?? [],
		amend: input.amend ?? false,
	});
}

/** 暂存区为空时走 smart commit：自动全量暂存并提交未暂存 + 未跟踪变更 */
describe('resolveCommitScope smart commit', () => {
	it('暂存区为空且无冲突时自动全量暂存，提交数为未暂存 + 未跟踪数', () => {
		expect(scopeOf({ unstaged: ['a.ts', 'b.ts'], untracked: ['c.ts'] })).toEqual({ autoStageAll: true, commitCount: 3 });
	});

	it('存在暂存内容时不自动暂存，只提交暂存区', () => {
		expect(scopeOf({ staged: ['a.ts'], unstaged: ['b.ts'] })).toEqual({ autoStageAll: false, commitCount: 1 });
	});

	it('存在未解决冲突时不自动暂存，只提交暂存区', () => {
		expect(scopeOf({ unstaged: ['a.ts'], conflicts: ['c.ts'] })).toEqual({ autoStageAll: false, commitCount: 0 });
	});

	it('修补上次提交不触发自动暂存，只提交暂存区', () => {
		expect(scopeOf({ unstaged: ['a.ts'], amend: true })).toEqual({ autoStageAll: false, commitCount: 0 });
	});

	it('无任何可提交内容时提交数为 0', () => {
		expect(scopeOf({})).toEqual({ autoStageAll: false, commitCount: 0 });
	});

	it('暂存区非空但同时存在未暂存/未跟踪变更时，提交数仍为暂存数', () => {
		expect(scopeOf({ staged: ['s.ts'], unstaged: ['u.ts'], untracked: ['n.ts'] })).toEqual({
			autoStageAll: false,
			commitCount: 1,
		});
	});
});
