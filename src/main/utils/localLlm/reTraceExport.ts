/**
 * RE 轨迹导出：把全部会话（含工具调用与结果）写入 JSONL 文件，供后续分析或微调。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ReSessionStore } from './reSessionStore';

// 导出全部会话
export async function exportReTraces(
  dir: string,
  store: ReSessionStore,
): Promise<{ path: string; count: number }> {
  const sessions = await store.all();
  const exportDir = path.join(dir, 'exports');
  await fs.mkdir(exportDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
  let file = path.join(exportDir, `re-traces-${stamp}.jsonl`);
  for (let n = 2; ; n += 1) {
    try {
      await fs.access(file);
      file = path.join(exportDir, `re-traces-${stamp}-${n}.jsonl`);
    } catch {
      break;
    }
  }
  const lines = sessions.map((session) => JSON.stringify(session));
  await fs.writeFile(file, lines.length > 0 ? `${lines.join('\n')}\n` : '', 'utf8');
  return { path: file, count: sessions.length };
}
