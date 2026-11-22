// info GPT-SoVITS 服务启动可观测性帮手：子进程 stderr 落盘（崩溃有迹可循）

import { mkdirSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import path from 'node:path';

/** 已确保存在的日志目录（进程级一次，避免每块 stderr 都 stat） */
let ensuredDir = '';

/**
 * 将服务子进程 stderr 块追加写入服务日志。
 * 目录缺失自动创建；写入失败静默（日志帮手不影响服务生命周期）。
 * @param logPath 服务日志路径
 * @param chunk 子进程 stderr 输出块
 */
export async function appendGptSovitsServerLog(
  logPath: string,
  chunk: string | Buffer,
): Promise<void> {
  try {
    const dir = path.dirname(logPath);
    if (ensuredDir !== dir) {
      mkdirSync(dir, { recursive: true });
      ensuredDir = dir;
    }
    await appendFile(logPath, chunk);
  } catch {
    // info 日志帮手失败静默（磁盘满/非法路径等），不阻断服务进程管理
  }
}
