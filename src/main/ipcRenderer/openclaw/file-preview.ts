import { app, ipcMain } from 'electron';
import { homedir } from 'node:os';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { expandPath } from '../../utils/openclaw/utils/paths';

const FILE_PREVIEW_MAX_TEXT_BYTES = 2 * 1024 * 1024;

const FILE_PREVIEW_MAX_BINARY_BYTES = 50 * 1024 * 1024;

const FILE_PREVIEW_TREE_MAX_DEPTH = 6;

const FILE_PREVIEW_TREE_MAX_NODES = 5000;

const FILE_PREVIEW_DIR_BLACKLIST = new Set([
  'node_modules',
  '.venv',
  '__pycache__',
  '.git',
  'dist',
  'build',
  '.next',
  '.turbo',
  '.cache',
]);

const EXT_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.ts': 'text/typescript',
  '.py': 'text/x-python',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

type FilePreviewTreeOptions = {
  maxDepth?: number;
  maxNodes?: number;
  includeHidden?: boolean;
};

type FilePreviewTreeNode = {
  name: string;
  relPath: string;
  absPath: string;
  isDir: boolean;
  size?: number;
  mtime?: number;
  children?: FilePreviewTreeNode[];
};

type ResolvedSandboxedPath = {
  realPath: string;
  readOnly: boolean;
};

function getMimeType(ext: string): string {
  return EXT_MIME_MAP[ext.toLowerCase()] || 'application/octet-stream';
}

function isPathInside(child: string, parent: string): boolean {
  const childPath = resolve(child);
  const parentPath = resolve(parent);
  if (process.platform === 'win32') {
    const normalizedChild = childPath.toLowerCase();
    const normalizedParent = parentPath.toLowerCase();
    return normalizedChild === normalizedParent || normalizedChild.startsWith(`${normalizedParent}${sep}`);
  }
  return childPath === parentPath || childPath.startsWith(`${parentPath}${sep}`);
}

function getOpenClawMediaRoots(): string[] {
  const openClawDir = resolve(join(homedir(), '.openclaw'));
  return [
    resolve(join(openClawDir, 'media', 'outbound')),
    resolve(join(openClawDir, 'media', 'outgoing')),
  ];
}

function getFilePreviewReadRoots(): string[] {
  const openClawDir = resolve(join(homedir(), '.openclaw'));
  const roots = [
    ...getOpenClawMediaRoots(),
    resolve(join(openClawDir, 'workspace')),
    resolve(join(openClawDir, 'agents')),
  ];
  try {
    roots.push(resolve(app.getPath('userData')));
  } catch {
    // userData 在 Electron 运行时可用，测试环境下可能不可用。
  }
  try {
    roots.push(resolve(join(app.getAppPath(), 'resources')));
  } catch {
    // getAppPath 在测试环境下可能不可用。
  }
  if (app.isPackaged) {
    roots.push(resolve(join(process.resourcesPath, 'resources')));
    roots.push(resolve(join(process.resourcesPath, 'openclaw')));
  }
  return roots;
}

function getFilePreviewWriteRoots(): string[] {
  const roots = [...getOpenClawMediaRoots()];
  try {
    roots.push(resolve(app.getPath('userData')));
  } catch {
    // userData 在 Electron 运行时可用，测试环境下可能不可用。
  }
  return roots;
}

async function resolveSandboxedPath(input: string, mode: 'read' | 'write' = 'read'): Promise<ResolvedSandboxedPath> {
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error('outsideSandbox');
  }
  const expanded = expandPath(input);
  let resolvedPath: string;
  try {
    resolvedPath = await realpath(expanded);
  } catch {
    resolvedPath = resolve(expanded);
  }
  const writeRoots = getFilePreviewWriteRoots();
  if (writeRoots.some((root) => isPathInside(resolvedPath, root))) {
    return { realPath: resolvedPath, readOnly: false };
  }
  if (mode === 'write') {
    throw new Error('readOnlyRoot');
  }
  if (getFilePreviewReadRoots().some((root) => isPathInside(resolvedPath, root))) {
    return { realPath: resolvedPath, readOnly: true };
  }
  throw new Error('outsideSandbox');
}

function looksLikeBinary(buffer: Buffer): boolean {
  const limit = Math.min(buffer.length, 8192);
  for (let index = 0; index < limit; index += 1) {
    if (buffer[index] === 0) return true;
  }
  return false;
}

function shouldSkipDirEntry(name: string, includeHidden: boolean): boolean {
  if (FILE_PREVIEW_DIR_BLACKLIST.has(name)) return true;
  if (!includeHidden && name.startsWith('.')) return true;
  return false;
}

function shouldSkipFileEntry(name: string, includeHidden: boolean): boolean {
  if (!includeHidden && name.startsWith('.')) return true;
  return false;
}

function normalizeFilePreviewError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message === 'outsideSandbox' || message === 'readOnlyRoot') return message;
  if (message.includes('ENOENT')) return 'notFound';
  return message;
}

export function initOpenClawFilePreviewIpc(): void {
  ipcMain.handle('file:readText', async (_, inputPath: string) => {
    try {
      const { realPath, readOnly } = await resolveSandboxedPath(inputPath, 'read');
      const fileStat = await stat(realPath);
      if (!fileStat.isFile()) return { ok: false, error: 'notFound' };
      if (fileStat.size > FILE_PREVIEW_MAX_TEXT_BYTES) return { ok: false, error: 'tooLarge', size: fileStat.size };
      const buffer = await readFile(realPath);
      if (looksLikeBinary(buffer)) return { ok: false, error: 'binary', size: fileStat.size };
      return { ok: true, content: buffer.toString('utf8'), mimeType: getMimeType(extname(realPath)), size: fileStat.size, readOnly };
    } catch (error) {
      return { ok: false, error: normalizeFilePreviewError(error) };
    }
  });

  ipcMain.handle('file:readBinary', async (_, inputPath: string, opts?: { maxBytes?: number }) => {
    try {
      const { realPath, readOnly } = await resolveSandboxedPath(inputPath, 'read');
      const fileStat = await stat(realPath);
      if (!fileStat.isFile()) return { ok: false, error: 'notFound' };
      const cap = Math.max(1, Math.min(opts?.maxBytes ?? FILE_PREVIEW_MAX_BINARY_BYTES, FILE_PREVIEW_MAX_BINARY_BYTES));
      if (fileStat.size > cap) return { ok: false, error: 'tooLarge', size: fileStat.size };
      const buffer = await readFile(realPath);
      const data = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
      return { ok: true, data, mimeType: getMimeType(extname(realPath)), size: fileStat.size, readOnly };
    } catch (error) {
      return { ok: false, error: normalizeFilePreviewError(error) };
    }
  });

  ipcMain.handle('file:writeText', async (_, inputPath: string, content: string) => {
    try {
      if (typeof content !== 'string') return { ok: false, error: 'invalidContent' };
      if (Buffer.byteLength(content, 'utf8') > FILE_PREVIEW_MAX_TEXT_BYTES) return { ok: false, error: 'tooLarge' };
      const { realPath } = await resolveSandboxedPath(inputPath, 'write');
      const fileStat = await stat(realPath);
      if (!fileStat.isFile()) return { ok: false, error: 'notFound' };
      await writeFile(realPath, content, 'utf8');
      return { ok: true };
    } catch (error) {
      return { ok: false, error: normalizeFilePreviewError(error) };
    }
  });

  ipcMain.handle('file:stat', async (_, inputPath: string) => {
    try {
      const { realPath, readOnly } = await resolveSandboxedPath(inputPath, 'read');
      const fileStat = await stat(realPath);
      return { ok: true, size: fileStat.size, mtime: fileStat.mtimeMs, isFile: fileStat.isFile(), isDir: fileStat.isDirectory(), readOnly };
    } catch (error) {
      return { ok: false, error: normalizeFilePreviewError(error) };
    }
  });

  ipcMain.handle('file:listDir', async (_, inputPath: string) => {
    try {
      const { realPath } = await resolveSandboxedPath(inputPath, 'read');
      const dirents = await readdir(realPath, { withFileTypes: true });
      const entries = await Promise.all(dirents.map(async (entry) => {
        const absPath = join(realPath, entry.name);
        let size = 0;
        try {
          if (entry.isFile()) size = (await stat(absPath)).size;
        } catch {
          // 目录扫描期间文件可能被删除，忽略单项失败。
        }
        return { name: entry.name, path: absPath, isDir: entry.isDirectory(), size };
      }));
      return { ok: true, entries };
    } catch (error) {
      return { ok: false, error: normalizeFilePreviewError(error) };
    }
  });

  ipcMain.handle('file:listTree', async (_, inputPath: string, opts?: FilePreviewTreeOptions) => {
    try {
      const { realPath } = await resolveSandboxedPath(inputPath, 'read');
      const rootStat = await stat(realPath);
      if (!rootStat.isDirectory()) return { ok: false, error: 'notDirectory' };
      const maxDepth = Math.max(1, Math.min(opts?.maxDepth ?? FILE_PREVIEW_TREE_MAX_DEPTH, 12));
      const maxNodes = Math.max(1, Math.min(opts?.maxNodes ?? FILE_PREVIEW_TREE_MAX_NODES, 50000));
      const includeHidden = Boolean(opts?.includeHidden);
      let nodeCount = 0;
      let truncated = false;

      const walk = async (absDir: string, depth: number): Promise<FilePreviewTreeNode[] | undefined> => {
        if (depth > maxDepth || truncated) return undefined;
        let dirents;
        try {
          dirents = await readdir(absDir, { withFileTypes: true });
        } catch {
          return [];
        }
        const children: FilePreviewTreeNode[] = [];
        for (const entry of dirents) {
          if (truncated) break;
          const isDir = entry.isDirectory();
          const isFile = entry.isFile();
          if (!isDir && !isFile) continue;
          if (isDir && shouldSkipDirEntry(entry.name, includeHidden)) continue;
          if (isFile && shouldSkipFileEntry(entry.name, includeHidden)) continue;
          if (nodeCount >= maxNodes) {
            truncated = true;
            break;
          }
          nodeCount += 1;
          const absPath = join(absDir, entry.name);
          const relPath = relative(realPath, absPath).split(sep).join('/');
          const node: FilePreviewTreeNode = { name: entry.name, relPath, absPath, isDir };
          try {
            const entryStat = await stat(absPath);
            node.mtime = entryStat.mtimeMs;
            if (isFile) node.size = entryStat.size;
          } catch {
            // 目录扫描期间文件可能被删除，忽略单项失败。
          }
          if (isDir) node.children = (await walk(absPath, depth + 1)) ?? [];
          children.push(node);
        }
        children.sort((left, right) => {
          if (left.isDir !== right.isDir) return left.isDir ? -1 : 1;
          return left.name.localeCompare(right.name);
        });
        return children;
      };

      const root: FilePreviewTreeNode = {
        name: basename(realPath) || realPath,
        relPath: '',
        absPath: realPath,
        isDir: true,
        mtime: rootStat.mtimeMs,
        children: (await walk(realPath, 1)) ?? [],
      };

      return { ok: true, root, truncated };
    } catch (error) {
      return { ok: false, error: normalizeFilePreviewError(error) };
    }
  });
}
