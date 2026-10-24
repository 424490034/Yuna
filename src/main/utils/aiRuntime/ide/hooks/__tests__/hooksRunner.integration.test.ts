/**
 * 钩子真实执行集成测试：走生产子进程执行器读取 `.yuna/hooks.json`。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runSessionEndHooks } from '../hooksService';

/** 临时工作区 */
let root = '';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-hooks-run-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

describe('runSessionEndHooks（真实子进程）', () => {
  it('执行脚本并收集 stdout 结论', async () => {
    const hookScript = path.join(root, 'hook.cjs');
    await fs.writeFile(
      hookScript,
      [
        'let raw = "";',
        'process.stdin.on("data", (chunk) => { raw += chunk.toString(); });',
        'process.stdin.on("end", () => {',
        '  const payload = JSON.parse(raw);',
        '  process.stdout.write(JSON.stringify({ note: `session=${payload.sessionId}` }));',
        '});',
      ].join('\n'),
      'utf8',
    );
    const hooksDir = path.join(root, '.yuna');
    await fs.mkdir(hooksDir, { recursive: true });
    await fs.writeFile(
      path.join(hooksDir, 'hooks.json'),
      JSON.stringify({ hooks: [{ kind: 'session-end', command: `node "${hookScript}"`, timeoutMs: 10_000 }] }),
      'utf8',
    );

    const result = await runSessionEndHooks({ workspaceRoot: root, sessionId: 'thread-integration' });
    expect(result.errors).toEqual([]);
    expect(result.notes).toEqual(['session=thread-integration']);
  }, 20_000);

  it('非零退出码记录错误且不抛出', async () => {
    const hooksDir = path.join(root, '.yuna');
    await fs.mkdir(hooksDir, { recursive: true });
    await fs.writeFile(
      path.join(hooksDir, 'hooks.json'),
      JSON.stringify({ hooks: [{ kind: 'session-end', command: 'node -e "process.exit(2)"' }] }),
      'utf8',
    );
    const result = await runSessionEndHooks({ workspaceRoot: root, sessionId: 'thread-fail' });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('退出码');
  }, 20_000);
});
