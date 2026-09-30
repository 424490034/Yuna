import { buildCommitSummary, shouldRenderCommitSummary } from '../scmCommitSummary';

/** 取指定分组的条目，便于断言勾选态 */
function itemsOf(summary: ReturnType<typeof buildCommitSummary>, key: 'conflict' | 'staged' | 'unstaged' | 'untracked') {
	return (summary.groups.find((g) => g.key === key)?.items ?? []).map((i) => `${i.path}:${i.included}`);
}

/** buildCommitSummary：暂存区为空且无冲突时触发 smart commit 全量纳入 */
describe('buildCommitSummary smart commit', () => {
  it('stages everything when nothing is staged and no conflicts exist', () => {
    const s = buildCommitSummary({ staged: [], unstaged: ['a.ts', 'b.ts'], untracked: ['c.ts'], conflicts: [], amend: false });
    expect(s.autoStageAll).toBe(true);
    expect(s.commitCount).toBe(3);
    expect(s.included).toBe(0);
    expect(s.total).toBe(3);
  });

  it('does not auto stage when something is already staged (only staged is committed)', () => {
    const s = buildCommitSummary({ staged: ['a.ts'], unstaged: ['b.ts'], untracked: [], conflicts: [], amend: false });
    expect(s.autoStageAll).toBe(false);
    expect(s.commitCount).toBe(1);
    expect(s.included).toBe(1);
    expect(s.total).toBe(2);
  });

  it('does not auto stage on amend even with an empty index', () => {
    const s = buildCommitSummary({ staged: [], unstaged: ['a.ts'], untracked: [], conflicts: [], amend: true });
    expect(s.autoStageAll).toBe(false);
    expect(s.commitCount).toBe(0);
  });

  it('never auto stages when unresolved conflicts exist (git add would commit conflict markers)', () => {
    const s = buildCommitSummary({ staged: [], unstaged: ['a.ts'], untracked: [], conflicts: ['c.ts'], amend: false });
    expect(s.autoStageAll).toBe(false);
    expect(s.commitCount).toBe(0);
    // 冲突文件仍计入变更总数，供摘要展示
    expect(s.total).toBe(2);
  });

  it('does not auto stage when there is nothing to stage at all', () => {
    const s = buildCommitSummary({ staged: [], unstaged: [], untracked: [], conflicts: [], amend: false });
    expect(s.autoStageAll).toBe(false);
    expect(s.commitCount).toBe(0);
    expect(s.total).toBe(0);
  });
});

/** buildCommitSummary：勾选态恒等于暂存态，跨分组一致 */
describe('buildCommitSummary included state', () => {
  it('marks only staged paths as included across every group', () => {
    const s = buildCommitSummary({ staged: ['a.ts'], unstaged: ['b.ts'], untracked: ['c.ts'], conflicts: [], amend: false });
    expect(itemsOf(s, 'staged')).toEqual(['a.ts:true']);
    expect(itemsOf(s, 'unstaged')).toEqual(['b.ts:false']);
    expect(itemsOf(s, 'untracked')).toEqual(['c.ts:false']);
  });

  it('marks a partially staged file as included in both the staged and unstaged groups', () => {
    const s = buildCommitSummary({ staged: ['a.ts'], unstaged: ['a.ts'], untracked: [], conflicts: [], amend: false });
    expect(itemsOf(s, 'staged')).toEqual(['a.ts:true']);
    expect(itemsOf(s, 'unstaged')).toEqual(['a.ts:true']);
    // 同一文件只算一个变更
    expect(s.total).toBe(1);
    expect(s.commitCount).toBe(1);
  });

  it('excludes a staged path once it is not in the index any more', () => {
    const s = buildCommitSummary({ staged: [], unstaged: ['a.ts'], untracked: [], conflicts: [], amend: false });
    expect(itemsOf(s, 'unstaged')).toEqual(['a.ts:false']);
  });
});

/** shouldRenderCommitSummary：无变更时不渲染摘要区 */
describe('shouldRenderCommitSummary', () => {
  it('hides the summary when there are no changes', () => {
    expect(shouldRenderCommitSummary(buildCommitSummary({ staged: [], unstaged: [], untracked: [], conflicts: [], amend: false }))).toBe(false);
  });

  it('shows the summary when any change exists', () => {
    expect(shouldRenderCommitSummary(buildCommitSummary({ staged: [], unstaged: [], untracked: ['a.ts'], conflicts: [], amend: false }))).toBe(true);
  });
});
