import path from 'node:path';
import fs from 'node:fs/promises';
import { collectFiles } from './workspaceFileListCore';
import {
  createSymbolIndexStore,
  extractSymbolsFromContent,
  matchSymbolHits,
  type SymbolEntry,
} from '../../../aiRuntime/ide/chat/symbolIndexCore';

/** 符号扫描参与的语言扩展（源码文本文件） */
const SYMBOL_FILE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs',
  '.java', '.kt', '.swift', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.rb',
]);
/** 符号扫描文件数上限 */
const MAX_SYMBOL_FILES = 400;
/** 符号命中上限（渲染端 quickOpen 展示条数） */
export const MAX_SYMBOL_HITS = 60;

/**
 * 轻量文本符号搜索：持久索引 + mtime 失效增量重扫（无 LSP 依赖）。
 * 文件 mtime 未变的直接复用缓存符号；变化或缺失的文件才读盘重提。
 * 返回按「名称前缀命中优先 + 文件路径」排序的 top-K 命中。
 */
const symbolIndexStore = createSymbolIndexStore();
export async function searchSymbolsInWorkspace(
  root: string,
  query: string,
  limit: number,
): Promise<Array<{ name: string; path: string; line: number; kind: string }>> {
  const all = await collectFiles(root);
  const files = all
    .filter((p) => {
      if (p.endsWith('/')) return false;
      const ext = path.extname(p).toLowerCase();
      return SYMBOL_FILE_EXTENSIONS.has(ext);
    })
    .slice(0, MAX_SYMBOL_FILES);
  // info 切根时清空旧索引，防跨工作区符号串扰
  const cached = symbolIndexStore.get(root);
  if (!cached) {
    symbolIndexStore.clear(root);
  }
  for (const rel of files) {
    const cachedEntry = cached?.get(rel);
    let absPath: string;
    try {
      absPath = path.join(root, rel);
      const stat = await fs.stat(absPath);
      // info mtime 未变则命中缓存，跳过读盘
      if (cachedEntry && cachedEntry.mtimeMs === stat.mtimeMs) {
        continue;
      }
      const content = await fs.readFile(absPath, 'utf-8');
      symbolIndexStore.set(root, rel, {
        mtimeMs: stat.mtimeMs,
        symbols: extractSymbolsFromContent(rel, content),
      });
    } catch {
      continue;
    }
  }
  // info 汇总索引内全部符号做内存匹配（文件被删除的条目自然不参与）
  const allSymbols: SymbolEntry[] = [];
  const fileMap = symbolIndexStore.get(root);
  if (fileMap) {
    const validFiles = new Set(files);
    for (const [rel, entry] of fileMap) {
      if (validFiles.has(rel)) {
        allSymbols.push(...entry.symbols);
      }
    }
  }
  return matchSymbolHits(allSymbols, query, limit);
}

/** 清空符号索引缓存（重置 IDE 数据目录用） */
export function clearSymbolIndexStore(): void {
  symbolIndexStore.clearAll();
}
