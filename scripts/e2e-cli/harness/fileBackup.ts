// info 磁盘文件快照与恢复（用例会写用户真实 CLI 配置，结束后必须还原）

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// info 快照内容：文件原本是否存在 + 原始字节
export interface FileSnapshot {
  filePath: string;
  existed: boolean;
  content: string;
}

/** 读取文件快照（不存在记为 absent，不抛错） */
export function snapshotFile(filePath: string): FileSnapshot {
  try {
    return { filePath, existed: true, content: fs.readFileSync(filePath, 'utf8') };
  } catch {
    return { filePath, existed: false, content: '' };
  }
}

/** 恢复文件快照：原本不存在则删除（含清理空父目录由调用方决定） */
export function restoreFile(snapshot: FileSnapshot): void {
  if (!snapshot.existed) {
    try {
      fs.rmSync(snapshot.filePath, { force: true });
    } catch {
      // info 文件可能已被其他进程删除
    }
    return;
  }
  try {
    fs.mkdirSync(path.dirname(snapshot.filePath), { recursive: true });
    fs.writeFileSync(snapshot.filePath, snapshot.content, 'utf8');
  } catch {
    // info 恢复失败不阻断其他清理步骤
  }
}

/**
 * 清理本轮启动产生的临时启动脚本。
 * 启动器写出的 bat 由主进程 60s 后自删；用例提前结束应用时需自行清理，避免临时目录残留。
 * 只删除本次运行时间点之后生成的同工具脚本，不触碰用户其他文件。
 */
export function removeStaleLaunchScripts(toolId: string, sinceMs: number): string[] {
  const tempDir = os.tmpdir();
  const prefix = `code-cli-${toolId}-`;
  const removed: string[] = [];
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(tempDir);
  } catch {
    return removed;
  }
  for (const entry of entries) {
    if (!entry.startsWith(prefix) || !entry.endsWith('.bat')) continue;
    const filePath = path.join(tempDir, entry);
    try {
      if (fs.statSync(filePath).mtimeMs < sinceMs) continue;
      fs.rmSync(filePath, { force: true });
      removed.push(filePath);
    } catch {
      // info 文件已被删除或无权访问
    }
  }
  return removed;
}
