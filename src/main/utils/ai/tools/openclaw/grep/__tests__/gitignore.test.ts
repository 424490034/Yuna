import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { openclawGrepTool } from '../tool';

/** 临时目录 */
let tmpRoot = '';

describe('openclawGrep .gitignore 过滤', () => {
  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'grep-gitignore-'));
    await fs.writeFile(path.join(tmpRoot, '.gitignore'), '*.log\n!keep.log\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'hit.txt'), 'needle here\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'skip.log'), 'needle in log\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'keep.log'), 'needle kept\n', 'utf-8');
  });

  afterEach(async () => {
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true });
      tmpRoot = '';
    }
  });

  it('被忽略文件不命中；否定恢复文件命中', async () => {
    const result = await openclawGrepTool.execute({
      pattern: 'needle',
      path: tmpRoot,
      outputMode: 'content',
      headLimit: 100,
      maxFileSize: 10 * 1024 * 1024,
    });
    const shaped = result as { results?: Array<{ relativePath?: string; file?: string }> };
    const rels = (shaped.results ?? []).map((r) => r.relativePath ?? r.file ?? '');
    expect(rels.some((r) => r.endsWith('hit.txt'))).toBe(true);
    expect(rels.some((r) => r.endsWith('keep.log'))).toBe(true);
    expect(rels.some((r) => r.endsWith('skip.log'))).toBe(false);
  }, 10000);
});
