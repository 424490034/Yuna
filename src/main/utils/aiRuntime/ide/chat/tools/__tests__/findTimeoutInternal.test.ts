/**
 * find 墙钟超时直测：超时后必须标记 INCOMPLETE，且不得把无命中当成不存在。
 * 通过内部 timeoutMs 覆盖触发，不依赖真实 20s 等待。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runFind } from '../findToolCore';

/** 建临时工作区 */
function makeWorkspace(): string {
  return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'find-timeout-'));
}

/** 写文件（自动建父目录） */
function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf-8');
}

describe('find 超时守卫', () => {
  let root = '';

  beforeAll(() => {
    root = makeWorkspace();
    for (let i = 0; i < 20; i += 1) {
      write(root, `src/file-${i}.ts`, `export function needle${i}() {\n  return ${i};\n}\n`);
    }
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('超时后返回 timedOut 与 INCOMPLETE 提示', async () => {
    const result = await runFind({ root, query: 'needle function', timeoutMs: 1 });
    expect(result.stats.timedOut).toBe(true);
    expect(result.text).toContain('timed out');
    expect(result.text).toContain('INCOMPLETE');
  });
});
