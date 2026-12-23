/**
 * 模型目录残留清理：只识别与删除下载中断残留和备份文件，绝不触碰 .gguf 权重。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';

// 残留文件条目
export interface CleanupItem {
  // 绝对路径
  fullPath: string;
  // 相对模型目录路径（用于提交清理请求）
  relativePath: string;
  // 文件名
  name: string;
  // 字节数
  sizeBytes: number;
  // 残留类别
  kind: 'aria2-control' | 'partial-download' | 'backup' | 'temp';
}

// 扫描结果
export interface CleanupScanResult {
  // 模型目录；未配置时为 null
  modelsDir: string | null;
  // 可清理条目
  items: CleanupItem[];
  // 合计字节数
  totalBytes: number;
}

// 允许清理的后缀/名称判定（严格白名单）
export function isSafeLeftoverName(name: string): { ok: boolean; kind: CleanupItem['kind'] } {
  const lower = name.toLowerCase();
  if (lower.endsWith('.gguf')) {
    return { ok: false, kind: 'temp' };
  }
  if (lower.endsWith('.aria2')) {
    return { ok: true, kind: 'aria2-control' };
  }
  if (lower.endsWith('.part') || /\.part\d*$/.test(lower) || lower.endsWith('.crdownload')) {
    return { ok: true, kind: 'partial-download' };
  }
  if (lower.endsWith('.backup')) {
    return { ok: true, kind: 'backup' };
  }
  if (lower.endsWith('.tmp') || lower.endsWith('.partial')) {
    return { ok: true, kind: 'temp' };
  }
  return { ok: false, kind: 'temp' };
}

// 扫描模型目录（最多下钻 2 层，不跟随软链接/目录联接）
export async function scanModelCleanup(modelsDir: string | null): Promise<CleanupScanResult> {
  if (!modelsDir || !path.isAbsolute(modelsDir)) {
    return { modelsDir: null, items: [], totalBytes: 0 };
  }
  const items: CleanupItem[] = [];
  const root = path.resolve(modelsDir);

  async function walk(dir: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      // 显式拒绝软链接/目录联接，防止越出模型目录
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        if (depth < 2) {
          await walk(full, depth + 1);
        }
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const check = isSafeLeftoverName(entry.name);
      if (!check.ok) {
        continue;
      }
      try {
        const stat = await fs.stat(full);
        items.push({
          fullPath: full,
          relativePath: path.relative(root, full),
          name: entry.name,
          sizeBytes: stat.size,
          kind: check.kind,
        });
      } catch {
        // 单个文件 stat 失败跳过
      }
    }
  }

  await walk(root, 0);
  const totalBytes = items.reduce((sum, item) => sum + item.sizeBytes, 0);
  return { modelsDir: root, items, totalBytes };
}

// 按相对路径白名单清理（校验路径位于根目录内、非链接、后缀安全）
export async function cleanModelLeftovers(
  modelsDir: string,
  relativePaths: string[],
): Promise<{ removed: string[]; freedBytes: number; failed: Array<{ path: string; error: string }> }> {
  const root = path.resolve(modelsDir);
  const removed: string[] = [];
  const failed: Array<{ path: string; error: string }> = [];
  let freedBytes = 0;

  for (const rel of relativePaths.slice(0, 500)) {
    const target = path.resolve(root, rel);
    const inside = target.startsWith(root + path.sep);
    const nameOk = isSafeLeftoverName(path.basename(target)).ok;
    if (!inside || !nameOk) {
      failed.push({ path: rel, error: 'not_allowed' });
      continue;
    }
    try {
      const stat = await fs.lstat(target);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        failed.push({ path: rel, error: 'not_regular_file' });
        continue;
      }
      await fs.unlink(target);
      removed.push(rel);
      freedBytes += stat.size;
    } catch (error) {
      failed.push({ path: rel, error: error instanceof Error ? error.message.slice(0, 60) : 'failed' });
    }
  }

  return { removed, freedBytes, failed };
}
