/**
 * @jest-environment node
 */
/**
 * workflowGitToggleCore 单元测试：三档决策、非 git 降级、exclude 追加去重。
 */
import { buildGitExcludeAppend, planWorkflowGitToggle } from '../workflowGitToggleCore';

describe('planWorkflowGitToggle', () => {
  it('none 档位不做任何操作', () => {
    const plan = planWorkflowGitToggle({ mode: 'none', isGitRepository: true, paths: ['.yuna/workflows.json'] });
    expect(plan.effectiveMode).toBe('none');
    expect(plan.downgraded).toBe(false);
    expect(plan.stagePaths).toEqual([]);
    expect(plan.excludePaths).toEqual([]);
  });

  it('非 git 仓库时降级为 none', () => {
    const plan = planWorkflowGitToggle({ mode: 'stage', isGitRepository: false, paths: ['a'] });
    expect(plan.effectiveMode).toBe('none');
    expect(plan.downgraded).toBe(true);
    expect(plan.detail).toContain('不是 git 仓库');
  });

  it('stage 档位产出待暂存路径', () => {
    const plan = planWorkflowGitToggle({
      mode: 'stage',
      isGitRepository: true,
      paths: ['.yuna/workflows.json', '.yuna/hooks.json'],
    });
    expect(plan.effectiveMode).toBe('stage');
    expect(plan.stagePaths).toEqual(['.yuna/workflows.json', '.yuna/hooks.json']);
    expect(plan.excludePaths).toEqual([]);
  });

  it('exclude 档位产出排除路径', () => {
    const plan = planWorkflowGitToggle({
      mode: 'exclude',
      isGitRepository: true,
      paths: ['.yuna/workflows.json'],
    });
    expect(plan.effectiveMode).toBe('exclude');
    expect(plan.excludePaths).toEqual(['.yuna/workflows.json']);
    expect(plan.stagePaths).toEqual([]);
  });

  it('路径归一：去空白、反斜杠转正斜杠、去重', () => {
    const plan = planWorkflowGitToggle({
      mode: 'stage',
      isGitRepository: true,
      paths: [' .yuna\\workflows.json ', '.yuna/workflows.json', '  ', '.yuna\\hooks.json'],
    });
    expect(plan.stagePaths).toEqual(['.yuna/workflows.json', '.yuna/hooks.json']);
  });

  it('无路径时降级', () => {
    const plan = planWorkflowGitToggle({ mode: 'stage', isGitRepository: true, paths: [] });
    expect(plan.effectiveMode).toBe('none');
    expect(plan.downgraded).toBe(true);
  });
});

describe('buildGitExcludeAppend', () => {
  it('空文件时直接写入全部路径', () => {
    expect(buildGitExcludeAppend(['a', 'b'], '')).toBe('a\nb\n');
  });

  it('已存在的行不重复写入', () => {
    expect(buildGitExcludeAppend(['a', 'b'], 'a\n')).toBe('b\n');
  });

  it('全部已存在时返回 null', () => {
    expect(buildGitExcludeAppend(['a'], 'a\n')).toBeNull();
  });

  it('原文件无结尾换行时补前置换行', () => {
    expect(buildGitExcludeAppend(['b'], 'a')).toBe('\nb\n');
  });
});
