// info 状态目录独占锁：防同机多实例并发写同一份领域库
// info 进程被强杀时会留下陈旧锁文件，故按记录的进程号做存活性检测并自动接管

import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';

/** 锁文件名 */
const LOCK_FILE = 'state.lock';

/**
 * 判断锁文件记录的进程是否仍存活。
 * @param pid 进程号
 * @returns 是否存活；进程号不可解析时按「存活」处理（保守，避免误抢占）
 */
function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return true;
  }
  if (pid === process.pid) {
    return true;
  }
  try {
    // info 信号 0 仅探测存在性，不实际杀进程
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // info EPERM 说明进程存在但无权发信号，仍视为存活
    return (err as { code?: string }).code === 'EPERM';
  }
}

/**
 * 读取锁文件记录的进程号。
 * @param lockPath 锁文件路径
 * @returns 进程号；不可读/不可解析返回 undefined
 */
function readLockPid(lockPath: string): number | undefined {
  try {
    const pid = Number.parseInt(readFileSync(lockPath, 'utf8').trim(), 10);
    return Number.isFinite(pid) ? pid : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 获取状态目录独占锁（存活的持有者存在则失败，陈旧锁自动接管）。
 * @param dir 状态目录
 * @returns 释放函数
 */
export function acquireStateDirLock(dir: string): () => void {
  const lockPath = join(dir, LOCK_FILE);
  if (existsSync(lockPath)) {
    const holder = readLockPid(lockPath);
    // info 锁内容不可解析时保守拒绝：单实例是硬约束，宁可报错让人工确认，也不冒险双写
    if (holder === undefined || isProcessAlive(holder)) {
      throw new Error(`Super-agent 状态目录已被占用：${lockPath}`);
    }
    // info 持有者已退出（被强杀 / 崩溃）→ 接管陈旧锁
    try {
      unlinkSync(lockPath);
    } catch {
      // info 竞态下其他进程已清理，继续走创建分支
    }
  }
  // info 写入进程号便于异常退出后定位占用者
  const fd = openSync(lockPath, 'w');
  writeSync(fd, String(process.pid));
  closeSync(fd);
  return () => {
    try {
      // info 只删除自己持有的锁，避免误删已被接管的锁
      if (readLockPid(lockPath) === process.pid) {
        unlinkSync(lockPath);
      }
    } catch {
      // info 文件已不存在时忽略
    }
  };
}
