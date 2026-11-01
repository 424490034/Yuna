import { createGitignoreCascade, type GitignoreIo } from '../gitignoreCascadeCore';

/** 内存 Io：按绝对路径键返回预置内容 */
function memoryIo(files: Record<string, string>): GitignoreIo {
  return {
    readFile: async (absPath) => files[absPath] ?? null,
  };
}

describe('gitignoreCascadeCore 嵌套 .gitignore 级联', () => {
  it('根级模式忽略文件与目录；否定模式同层恢复', async () => {
    const cascade = createGitignoreCascade(
      '/ws',
      memoryIo({ '/ws/.gitignore': '*.log\n!keep.log\nbuild/\n' }),
    );
    expect(await cascade.isIgnored('a.log', false)).toBe(true);
    expect(await cascade.isIgnored('keep.log', false)).toBe(false);
    expect(await cascade.isIgnored('build', true)).toBe(true);
    expect(await cascade.isIgnored('src/a.ts', false)).toBe(false);
  });

  it('嵌套 .gitignore 仅作用于自身子树，深层否定可推翻浅层', async () => {
    const cascade = createGitignoreCascade(
      '/ws',
      memoryIo({
        '/ws/.gitignore': '*.tmp',
        '/ws/sub/.gitignore': 'secret.txt\n!important.tmp',
      }),
    );
    expect(await cascade.isIgnored('sub/secret.txt', false)).toBe(true);
    expect(await cascade.isIgnored('sub/ok.ts', false)).toBe(false);
    expect(await cascade.isIgnored('sub/x.tmp', false)).toBe(true);
    // info 深层否定推翻浅层忽略（根 'sub' 目录未被排除的前提下）
    expect(await cascade.isIgnored('sub/important.tmp', false)).toBe(false);
    expect(await cascade.isIgnored('secret.txt', false)).toBe(false);
  });

  it('无 .gitignore（读取 null）时全部放行且不重复读取', async () => {
    let reads = 0;
    const io: GitignoreIo = {
      readFile: async () => {
        reads += 1;
        return null;
      },
    };
    const cascade = createGitignoreCascade('/ws', io);
    expect(await cascade.isIgnored('a/b.ts', false)).toBe(false);
    expect(await cascade.isIgnored('a/c.ts', false)).toBe(false);
    // info 根与 a 两层各读一次（懒加载 + 缓存）
    expect(reads).toBe(2);
  });

  it('反斜杠与 ./ 前缀归一后判定', async () => {
    const cascade = createGitignoreCascade('/ws', memoryIo({ '/ws/.gitignore': 'skip/' }));
    expect(await cascade.isIgnored('sub\\skip', true)).toBe(true);
    expect(await cascade.isIgnored('./skip', true)).toBe(true);
    expect(await cascade.isIgnored('', true)).toBe(false);
  });

  it('并发探测同一目录只触发一次 .gitignore 读取', async () => {
    let reads = 0;
    const io: GitignoreIo = {
      readFile: async () => {
        reads += 1;
        return '*.log';
      },
    };
    const cascade = createGitignoreCascade('/ws', io);
    const results = await Promise.all([
      cascade.isIgnored('a.log', false),
      cascade.isIgnored('b.log', false),
    ]);
    expect(results).toEqual([true, true]);
    expect(reads).toBe(1);
  });
});
