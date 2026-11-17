/** 记忆夹具：写入可被辅助召回路径读取的最小记忆目录，并在结束后恢复。 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * 写入记忆夹具并返回清理函数。
 * 已存在 MEMORY.md 时先保存原文，追加索引后在清理时恢复原样。
 * @param workspaceRoot 工作区根目录
 * @param marker 记忆标记值
 * @returns 清理函数
 */
export function writeMemoryFixture(workspaceRoot: string, marker: string): () => void {
  const memoryDir = path.join(workspaceRoot, '.yuna', 'memory');
  const entrypoint = path.join(memoryDir, 'MEMORY.md');
  const noteName = `omp-aux-${Date.now()}.md`;
  const notePath = path.join(memoryDir, noteName);
  const originalEntry = fs.existsSync(entrypoint)
    ? fs.readFileSync(entrypoint, 'utf8')
    : null;
  fs.mkdirSync(memoryDir, { recursive: true });
  fs.writeFileSync(
    notePath,
    [
      '---',
      'name: OMP 辅助服务基线记忆',
      'description: 记录辅助服务基线标记，用于召回路径采集',
      'type: project',
      'veracity: stated',
      'trustTier: stated',
      '---',
      '',
      `OMP-AUX-MARK 的值为 ${marker}。`,
      '',
    ].join('\n'),
    'utf8',
  );
  const indexLine = `- [OMP 辅助服务基线记忆](${noteName}) - 记录辅助服务基线标记`;
  fs.writeFileSync(
    entrypoint,
    `${originalEntry ?? ''}${originalEntry && !originalEntry.endsWith('\n') ? '\n' : ''}${indexLine}\n`,
    'utf8',
  );
  return () => {
    fs.rmSync(notePath, { force: true });
    if (originalEntry === null) {
      fs.rmSync(entrypoint, { force: true });
    } else {
      fs.writeFileSync(entrypoint, originalEntry, 'utf8');
    }
    try {
      if (fs.readdirSync(memoryDir).length === 0) {
        fs.rmdirSync(memoryDir);
      }
    } catch {
      // info 目录已不存在时忽略清理失败
    }
  };
}
