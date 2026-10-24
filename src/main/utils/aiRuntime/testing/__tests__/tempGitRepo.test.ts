/**
 * 临时 git 仓库夹具测试
 */
import { createTempGitRepo, type TempGitRepo } from '../tempGitRepo';

describe('tempGitRepo', () => {
  let repo: TempGitRepo;

  beforeEach(() => {
    repo = createTempGitRepo();
  });

  afterEach(() => {
    repo.cleanup();
  });

  it('提交与分支操作可复现', () => {
    repo.write('a.txt', 'one\n');
    const first = repo.commit('初始提交');
    expect(first).toMatch(/^[0-9a-f]{40}$/);
    expect(repo.currentBranch()).toBe('main');
    repo.createBranch('feature');
    repo.write('b.txt', 'two\n');
    repo.commit('特性提交');
    expect(repo.run(['log', '--pretty=%s']).trim().split('\n')).toEqual(['特性提交', '初始提交']);
  });

  it('应用 unified diff 并反映到工作区状态', () => {
    repo.write('a.txt', 'one\n');
    repo.commit('初始提交');
    repo.write('a.txt', 'two\n');
    const patch = repo.run(['diff']);
    repo.run(['checkout', '--', 'a.txt']);
    expect(repo.status()).toBe('');
    repo.applyPatch(patch);
    expect(repo.read('a.txt')).toBe('two\n');
    expect(repo.status()).toContain('a.txt');
  });
});
