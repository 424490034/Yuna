import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { openclawGrepTool } from '../tool';

/** 临时目录（测试结束统一清理） */
let tmpRoot = '';

describe('openclawGrep 上下文行', () => {
  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'grep-context-'));
  });

  afterEach(async () => {
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true });
      tmpRoot = '';
    }
  });

  it('context 命中前后行原文（修复前取单行内容恒为空）', async () => {
    await fs.writeFile(
      path.join(tmpRoot, 'sample.txt'),
      ['line1', 'line2', 'needle line3', 'line4', 'line5'].join('\n'),
      'utf-8',
    );

    const result = await openclawGrepTool.execute({
      pattern: 'needle',
      path: tmpRoot,
      context: 1,
      outputMode: 'content',
      headLimit: 100,
      maxFileSize: 10 * 1024 * 1024,
    });

    const shaped = result as {
      success: boolean;
      results?: Array<{
        line: number;
        content: string;
        context?: Array<{ line: number; content: string }>;
      }>;
    };
    expect(shaped.success).toBe(true);
    const hit = shaped.results?.[0];
    expect(hit?.line).toBe(3);
    expect(hit?.content).toBe('needle line3');
    expect(hit?.context).toEqual([
      { line: 2, content: 'line2' },
      { line: 4, content: 'line4' },
    ]);
  }, 10000);

  it('无 context 请求时不构建上下文', async () => {
    await fs.writeFile(path.join(tmpRoot, 'plain.txt'), 'alpha\nneedle\nbeta\n', 'utf-8');

    const result = await openclawGrepTool.execute({
      pattern: 'needle',
      path: tmpRoot,
      outputMode: 'content',
      headLimit: 100,
      maxFileSize: 10 * 1024 * 1024,
    });

    const shaped = result as { results?: Array<{ context?: unknown }> };
    expect(shaped.results?.[0]?.context).toBeUndefined();
  }, 10000);
});
