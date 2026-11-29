// info 状态目录独占锁：防同机多实例并发写同一份领域库

import { closeSync, existsSync, openSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';

/** 锁文件名 */
const LOCK_FILE = 'state.lock';

/**
 * 获取状态目录独占锁（已存在则失败）。
 * @param dir 状态目录
 * @returns 释放函数
 */
export function acquireStateDirLock(dir: string): () => void {
  const lockPath = join(dir, LOCK_FILE);
  if (existsSync(lockPath)) {
    throw new Error(`Super-agent 状态目录已被占用：${lockPath}`);
  }
  // info 写入进程号便于异常退出后人工定位占用者
  const fd = openSync(lockPath, 'w');
  writeSync(fd, String(process.pid));
  closeSync(fd);
  return () => {
    try {
      unlinkSync(lockPath);
    } catch {
      // info 文件已不存在时忽略
    }
  };
}
