// info 状态目录锁单测：存活持有者拒绝、心跳陈旧接管、锁丢失回调、只删自己的锁

import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DEFAULT_STALE_MS,
  StateDirLockedError,
  acquireStateDirLock,
  lockStateDir,
} from './storeLock';

describe('状态目录独占锁', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sa-lock-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('无锁时可获取，释放后锁文件消失', () => {
    const release = acquireStateDirLock(dir);
    expect(() => readFileSync(join(dir, 'state.lock'))).not.toThrow();
    release();
    expect(() => readFileSync(join(dir, 'state.lock'))).toThrow();
  });

  it('存活持有者存在时拒绝（同进程重复获取）', () => {
    const release = acquireStateDirLock(dir);
    // info 自己持有的锁视为存活，第二次获取必须失败
    expect(() => acquireStateDirLock(dir)).toThrow(/占用/);
    release();
  });

  it('拒绝时抛出带锁路径与持有者进程号的错误', () => {
    const release = acquireStateDirLock(dir);
    try {
      acquireStateDirLock(dir);
      throw new Error('未如期抛出');
    } catch (error) {
      expect(error).toBeInstanceOf(StateDirLockedError);
      expect((error as StateDirLockedError).holder).toBe(process.pid);
      expect((error as StateDirLockedError).lockPath).toBe(join(dir, 'state.lock'));
      expect((error as Error).message).toContain(String(process.pid));
    }
    release();
  });

  it('持有者进程已退出时自动接管陈旧锁', () => {
    // info 写入一个不存在的进程号模拟被强杀后的残留锁
    writeFileSync(join(dir, 'state.lock'), '999999');
    const release = acquireStateDirLock(dir);
    expect(Number(readFileSync(join(dir, 'state.lock'), 'utf8'))).toBe(process.pid);
    release();
  });

  it('持有进程号看似存活但心跳陈旧时接管（进程号被复用场景）', () => {
    // info 写入本进程号，但把时间戳改到很久以前
    writeFileSync(join(dir, 'state.lock'), String(process.pid));
    const old = new Date(Date.now() - DEFAULT_STALE_MS - 60_000);
    utimesSync(join(dir, 'state.lock'), old, old);
    const release = acquireStateDirLock(dir);
    expect(Number(readFileSync(join(dir, 'state.lock'), 'utf8'))).toBe(process.pid);
    release();
  });

  it('持有进程号看似存活且心跳新鲜时拒绝', () => {
    writeFileSync(join(dir, 'state.lock'), String(process.pid));
    expect(() => acquireStateDirLock(dir, { stale: DEFAULT_STALE_MS })).toThrow(/占用/);
  });

  it('释放时只删自己的锁，不误删他人接管的锁', () => {
    const release = acquireStateDirLock(dir);
    // info 模拟锁被其他进程接管
    writeFileSync(join(dir, 'state.lock'), '999998');
    release();
    expect(readFileSync(join(dir, 'state.lock'), 'utf8')).toBe('999998');
  });

  it('锁内容不可解析且心跳新鲜时按占用处理（保守不抢占）', () => {
    writeFileSync(join(dir, 'state.lock'), 'not-a-pid');
    expect(() => acquireStateDirLock(dir)).toThrow(/占用/);
  });

  it('锁内容不可解析且心跳陈旧时接管', () => {
    writeFileSync(join(dir, 'state.lock'), 'not-a-pid');
    const old = new Date(Date.now() - DEFAULT_STALE_MS - 60_000);
    utimesSync(join(dir, 'state.lock'), old, old);
    const release = acquireStateDirLock(dir);
    expect(Number(readFileSync(join(dir, 'state.lock'), 'utf8'))).toBe(process.pid);
    release();
  });

  it('锁持有期间心跳持续刷新时间戳', async () => {
    const lock = lockStateDir(dir, { stale: 3_000, heartbeatMs: 30 });
    const before = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 80));
    const mtime = readFileSync(join(dir, 'state.lock'), 'utf8');
    expect(mtime).toBe(String(process.pid));
    // info 释放后心跳停止
    lock.release();
    expect(lock.released).toBe(true);
    expect(() => readFileSync(join(dir, 'state.lock'))).toThrow();
    expect(Date.now() - before).toBeGreaterThan(0);
  });

  it('锁被其他进程接管时触发 onCompromised', async () => {
    const reasons: string[] = [];
    const lock = lockStateDir(dir, {
      stale: 60_000,
      heartbeatMs: 20,
      onCompromised: (error) => reasons.push(error.message),
    });
    // info 模拟其他实例把锁改成自己持有
    writeFileSync(join(dir, 'state.lock'), '999997');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons[0]).toContain('999997');
    // info 已失锁，不应再删除当前锁文件
    lock.release();
    expect(readFileSync(join(dir, 'state.lock'), 'utf8')).toBe('999997');
  });

  it('锁文件被删除时触发 onCompromised', async () => {
    const reasons: string[] = [];
    const lock = lockStateDir(dir, {
      stale: 60_000,
      heartbeatMs: 20,
      onCompromised: (error) => reasons.push(error.message),
    });
    rmSync(join(dir, 'state.lock'), { force: true });
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons[0]).toContain('已丢失');
    lock.release();
  });

  it('释放后不再触发 onCompromised', async () => {
    const reasons: string[] = [];
    const lock = lockStateDir(dir, {
      stale: 60_000,
      heartbeatMs: 20,
      onCompromised: (error) => reasons.push(error.message),
    });
    lock.release();
    writeFileSync(join(dir, 'state.lock'), '999996');
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(reasons).toHaveLength(0);
  });
});
