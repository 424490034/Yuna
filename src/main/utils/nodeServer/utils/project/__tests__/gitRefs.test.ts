/**
 * gitRefs 读取测试：直接读取 refs 与 packed-refs，保持旧命令行分支列表口径。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as nodePath from 'node:path';
import { getGitList } from '../git';
import { readGitBranchRefs } from '../gitRefs';

/** 创建测试仓库目录 */
async function makeRepo(): Promise<string> {
  return fs.mkdtemp(nodePath.join(os.tmpdir(), 'yuna-git-refs-'));
}

/** 写入相对测试仓库的文件 */
async function writeRepoFile(repo: string, relative: string, content: string): Promise<void> {
  const target = nodePath.join(repo, relative);
  await fs.mkdir(nodePath.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

describe('gitRefs 分支读取', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
    );
  });

  it('读取松散与 packed 分支，过滤 tag 与远端 HEAD 符号引用', async () => {
    const repo = await makeRepo();
    tempDirs.push(repo);
    await writeRepoFile(repo, '.git/HEAD', 'ref: refs/heads/main\n');
    await writeRepoFile(repo, '.git/refs/heads/main', 'a'.repeat(40) + '\n');
    await writeRepoFile(repo, '.git/refs/heads/feature/login', 'b'.repeat(40) + '\n');
    await writeRepoFile(repo, '.git/refs/heads/main.lock', 'lock');
    await writeRepoFile(repo, '.git/refs/remotes/origin/main', 'c'.repeat(40) + '\n');
    await writeRepoFile(repo, '.git/refs/remotes/origin/HEAD', 'ref: refs/remotes/origin/main\n');
    await writeRepoFile(
      repo,
      '.git/packed-refs',
      [
        '# pack-refs with: peeled fully-peeled sorted',
        `${'d'.repeat(40)} refs/heads/release`,
        `${'e'.repeat(40)} refs/remotes/origin/release`,
        `${'f'.repeat(40)} refs/tags/v1.0.0`,
        `^${'1'.repeat(40)}`,
      ].join('\n'),
    );

    const refs = await readGitBranchRefs(repo);
    expect(refs).toEqual({
      locals: ['feature/login', 'main', 'release'],
      remotes: ['origin/main', 'origin/release'],
    });
    expect(await getGitList(repo)).toEqual([
      'feature/login',
      'main',
      'release',
      'remotes/origin/main',
      'remotes/origin/release',
    ]);
  });

  it('工作树 .git 文件经 gitdir/commondir 定位公共引用目录', async () => {
    const root = await makeRepo();
    tempDirs.push(root);
    const repo = nodePath.join(root, 'repo');
    await writeRepoFile(repo, '.git', 'gitdir: ../store/worktrees/wt\n');
    await writeRepoFile(root, 'store/worktrees/wt/commondir', '../..\n');
    await writeRepoFile(root, 'store/refs/heads/main', 'a'.repeat(40) + '\n');
    await writeRepoFile(root, 'store/packed-refs', `${'b'.repeat(40)} refs/heads/wt-branch\n`);

    expect(await readGitBranchRefs(repo)).toEqual({
      locals: ['main', 'wt-branch'],
      remotes: [],
    });
  });

  it('非 Git 目录返回 null，getGitList 直接回空数组不触发命令兜底', async () => {
    const dir = await makeRepo();
    tempDirs.push(dir);
    expect(await readGitBranchRefs(dir)).toBeNull();
    expect(await getGitList(dir)).toEqual([]);
    expect(await getGitList('')).toEqual([]);
  });

  it('空仓库返回空分支而不是 null', async () => {
    const repo = await makeRepo();
    tempDirs.push(repo);
    await writeRepoFile(repo, '.git/HEAD', 'ref: refs/heads/main\n');
    await fs.mkdir(nodePath.join(repo, '.git', 'refs', 'heads'), { recursive: true });
    expect(await readGitBranchRefs(repo)).toEqual({ locals: [], remotes: [] });
  });

  it('reftable 仓库交回命令行兜底，不误报空分支', async () => {
    const repo = await makeRepo();
    tempDirs.push(repo);
    await writeRepoFile(repo, '.git/HEAD', 'ref: refs/heads/main\n');
    await fs.mkdir(nodePath.join(repo, '.git', 'reftable'), { recursive: true });
    expect(await readGitBranchRefs(repo)).toBeNull();
  });

  it('refs 与 packed-refs 均不存在时交回命令行兜底', async () => {
    const repo = await makeRepo();
    tempDirs.push(repo);
    await writeRepoFile(repo, '.git/HEAD', 'ref: refs/heads/main\n');
    expect(await readGitBranchRefs(repo)).toBeNull();
  });
});
