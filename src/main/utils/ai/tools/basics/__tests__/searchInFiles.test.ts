import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { searchInFiles } from '../searchInFiles';

/** 临时目录（测试结束统一清理） */
let tmpRoot = '';

/** 递归删除临时目录 */
async function removeDir(dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true });
}

describe('searchInFiles 目录递归搜索', () => {
  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'search-in-files-'));
  });

  afterEach(async () => {
    if (tmpRoot) {
      await removeDir(tmpRoot);
      tmpRoot = '';
    }
  });

  it('命中嵌套子目录文件且递归正常终止', async () => {
    // info 三层嵌套：修复前首个子目录即无限递归（永不返回）
    const deepDir = path.join(tmpRoot, 'a', 'b', 'c');
    await fs.mkdir(deepDir, { recursive: true });
    await fs.writeFile(path.join(deepDir, 'hit.txt'), 'hello needle world\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'miss.txt'), 'nothing here\n', 'utf-8');

    const output = await searchInFiles.execute({
      directory: tmpRoot,
      query: 'needle',
    });

    const details = (output as { details?: { total?: number; results?: string[] } }).details;
    expect(details?.total).toBe(1);
    expect(details?.results?.[0]).toContain('hit.txt');
    expect(details?.results?.[0]).toContain(':1:');
  }, 10000);

  it('exclude 名单目录被跳过', async () => {
    const ignoredDir = path.join(tmpRoot, 'node_modules');
    await fs.mkdir(ignoredDir, { recursive: true });
    await fs.writeFile(path.join(ignoredDir, 'skip.txt'), 'needle in deps\n', 'utf-8');

    const output = await searchInFiles.execute({
      directory: tmpRoot,
      query: 'needle',
    });

    const details = (output as { details?: { total?: number } }).details;
    expect(details?.total).toBe(0);
  }, 10000);

  it('extensions 过滤仅保留指定扩展名', async () => {
    await fs.writeFile(path.join(tmpRoot, 'keep.ts'), 'const needle = 1;\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'drop.md'), 'needle here\n', 'utf-8');

    const output = await searchInFiles.execute({
      directory: tmpRoot,
      query: 'needle',
      extensions: ['.ts'],
    });

    const details = (output as { details?: { total?: number; results?: string[] } }).details;
    expect(details?.total).toBe(1);
    expect(details?.results?.[0]).toContain('keep.ts');
  }, 10000);

  it('.gitignore 忽略项不命中、否定恢复项命中', async () => {
    await fs.writeFile(path.join(tmpRoot, '.gitignore'), '*.ignored\n!important.ignored\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'a.ignored'), 'needle here\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'important.ignored'), 'needle kept\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'b.txt'), 'needle plain\n', 'utf-8');

    const output = await searchInFiles.execute({
      directory: tmpRoot,
      query: 'needle',
    });

    const details = (output as { details?: { total?: number; results?: string[] } }).details;
    const joined = (details?.results ?? []).join('\n');
    expect(joined).toContain('important.ignored');
    expect(joined).toContain('b.txt');
    expect(joined).not.toContain('a.ignored');
  }, 10000);
});
