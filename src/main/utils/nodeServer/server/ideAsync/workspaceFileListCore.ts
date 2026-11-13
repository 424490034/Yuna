import path from 'node:path';
import fs from 'node:fs/promises';
import { IGNORED_DIR_NAMES } from './workspaceGuardCore';

/** 递归列文件上限（防止超大仓库拖垮主进程） */
export const MAX_LIST_FILES = 5000;

/** 递归收集工作区内相对路径（忽略重目录，超上限即止；目录路径带尾斜杠） */
const FILE_LIST_CACHE_TTL_MS = 5000;
let fileListCache: {
  root: string;
  paths: string[];
  expires: number;
  /** 列表上限（上限变化时缓存失效重建） */
  maxFiles: number;
} | null = null;

/** 收集文件列表（带短 TTL 缓存：searchFiles 随 keystroke 高频触发，避免每次全量重扫） */
export async function collectFiles(root: string, maxFiles = MAX_LIST_FILES): Promise<string[]> {
  const now = Date.now();
  if (
    fileListCache &&
    fileListCache.root === root &&
    fileListCache.maxFiles === maxFiles &&
    now < fileListCache.expires
  ) {
    return fileListCache.paths;
  }
  const out: string[] = [];
  const walk = async (relDir: string): Promise<void> => {
    if (out.length >= maxFiles) {
      return;
    }
    const absDir = relDir ? path.join(root, relDir) : root;
    let dirents;
    try {
      dirents = await fs.readdir(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of dirents) {
      if (out.length >= maxFiles) {
        return;
      }
      const rel = relDir ? `${relDir}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (IGNORED_DIR_NAMES.has(ent.name)) {
          continue;
        }
        out.push(`${rel}/`);
        await walk(rel);
      } else if (ent.isFile()) {
        out.push(rel);
      }
    }
  };
  await walk('');
  fileListCache = { root, paths: out, expires: now + FILE_LIST_CACHE_TTL_MS, maxFiles };
  return out;
}
