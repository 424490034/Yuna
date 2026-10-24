/**
 * 假 DAP 适配器夹具测试（真实子进程 + 真实 DAP 帧）
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startDapSession } from '../../ide/dap/dapHost';
import { writeFakeDapAdapter } from '../fakeDapAdapter';

/** 等待子进程释放目录句柄后删除（Windows 文件锁） */
async function removeDirWithRetry(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      await new Promise<void>((resolve) => setTimeout(resolve, 200));
    }
  }
}

describe('fakeDapAdapter', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'fake-dap-'));
  });

  afterAll(async () => {
    await removeDirWithRetry(dir);
  });

  it('stdio：握手、断点、栈帧与 stopped 事件', async () => {
    const script = writeFakeDapAdapter(dir, 'stdio');
    const session = await startDapSession({
      command: process.execPath,
      args: [script],
      program: 'main.py',
      cwd: dir,
      timeoutMs: 5000,
    });
    try {
      const breakpoints = await session.setBreakpoints(path.join(dir, 'main.py'), [3]);
      expect(breakpoints?.breakpoints).toHaveLength(1);
      const frames = await session.stackTrace(1);
      expect(frames[0]).toMatchObject({ name: 'main', line: 3 });
      const stopped = session.waitForEvent('stopped', 2000);
      await session.continue(1);
      expect((await stopped)?.body).toMatchObject({ reason: 'breakpoint', threadId: 1 });
    } finally {
      session.dispose();
    }
  }, 20_000);

  it('socket：按端口启动并响应 continue', async () => {
    const script = writeFakeDapAdapter(dir, 'socket');
    const session = await startDapSession({
      command: process.execPath,
      transport: 'socket',
      args: [script],
      socketArgs: (port) => [script, String(port)],
      program: 'main.py',
      cwd: dir,
      timeoutMs: 5000,
    });
    try {
      const stopped = session.waitForEvent('stopped', 2000);
      await session.continue(1);
      expect((await stopped)?.body).toMatchObject({ reason: 'breakpoint' });
    } finally {
      session.dispose();
    }
  }, 20_000);
});
