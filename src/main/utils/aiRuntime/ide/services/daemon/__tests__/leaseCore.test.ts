import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { acquireDaemonLease, releaseDaemonLease } from '../leaseCore';
import type { DaemonLeaseHandle } from '../leaseCore';

/** 创建临时目录并在用例结束后清理 */
async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  return dir;
}

/** 读取错误码（避免使用类型断言） */
function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  if (!('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/** 从解析结果中取出 pid 字段（避免使用类型断言） */
function extractPid(parsed: unknown): unknown {
  if (typeof parsed !== 'object' || parsed === null) {
    return undefined;
  }
  if (!('pid' in parsed)) {
    return undefined;
  }
  return parsed.pid;
}

/** 等待指定时长 */
async function delay(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** 等待进程被系统回收并确认探测返回 ESRCH */
async function waitForPidGone(pid: number): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      expect(errorCodeOf(error)).toBe('ESRCH');
      return;
    }
    await delay(20);
  }
  throw new Error(`进程 ${pid} 未在预期时间内退出`);
}

/** 启动并等待一个立即退出的子进程，返回其已失效的 PID */
async function findDeadPid(): Promise<number> {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
  const pid = child.pid;
  if (pid === undefined) {
    throw new Error('子进程未返回 PID');
  }
  await new Promise<void>((resolve) => {
    child.on('exit', () => resolve());
    child.on('error', () => resolve());
  });
  await waitForPidGone(pid);
  return pid;
}

/** 过滤出非空的租约句柄 */
function isLeaseHandle(item: DaemonLeaseHandle | null): item is DaemonLeaseHandle {
  return item !== null;
}

describe('leaseCore 单实例租约', () => {
  it('首次获取返回句柄且并发第二次获取返回 null', async () => {
    const dir = await makeTempDir('lease-core-first-');
    try {
      const leasePath = path.join(dir, 'lease');
      const results = await Promise.all([
        acquireDaemonLease(leasePath),
        acquireDaemonLease(leasePath),
      ]);
      const handles = results.filter(isLeaseHandle);
      expect(handles).toHaveLength(1);
      expect(handles[0]?.pid).toBe(process.pid);
      expect(results.filter((item) => item === null)).toHaveLength(1);
      const handle = handles[0];
      if (handle === undefined) {
        throw new Error('未获取到租约句柄');
      }
      await handle.release();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('锁文件内容记录持有者 PID', async () => {
    const dir = await makeTempDir('lease-core-content-');
    try {
      const leasePath = path.join(dir, 'lease');
      const handle = await acquireDaemonLease(leasePath);
      expect(handle).not.toBeNull();
      if (handle === null) {
        throw new Error('未获取到租约句柄');
      }
      const raw = await fs.readFile(leasePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      expect(extractPid(parsed)).toBe(process.pid);
      await handle.release();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('释放租约后可再次获取', async () => {
    const dir = await makeTempDir('lease-core-release-');
    try {
      const leasePath = path.join(dir, 'lease');
      const first = await acquireDaemonLease(leasePath);
      expect(first).not.toBeNull();
      await first?.release();
      const second = await acquireDaemonLease(leasePath);
      expect(second).not.toBeNull();
      await second?.release();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('持有者进程已退出时可接管锁文件', async () => {
    const dir = await makeTempDir('lease-core-takeover-');
    try {
      const leasePath = path.join(dir, 'lease');
      const deadPid = await findDeadPid();
      await fs.writeFile(leasePath, JSON.stringify({ pid: deadPid }), 'utf8');
      const handle = await acquireDaemonLease(leasePath);
      expect(handle).not.toBeNull();
      expect(handle?.pid).toBe(process.pid);
      const raw = await fs.readFile(leasePath, 'utf8');
      expect(raw).toContain(String(process.pid));
      await handle?.release();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('释放已被删除的锁文件不抛错', async () => {
    const dir = await makeTempDir('lease-core-missing-');
    try {
      const leasePath = path.join(dir, 'lease');
      const handle = await acquireDaemonLease(leasePath);
      expect(handle).not.toBeNull();
      if (handle === null) {
        throw new Error('未获取到租约句柄');
      }
      await fs.rm(leasePath, { force: true });
      await expect(releaseDaemonLease(handle)).resolves.toBeUndefined();
      await expect(handle.release()).resolves.toBeUndefined();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
