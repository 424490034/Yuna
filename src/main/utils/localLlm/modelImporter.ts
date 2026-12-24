/**
 * 本地模型文件夹导入：把外部目录里的 .gguf 文件以硬链接（失败退复制）或复制方式入库。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';

// 导入预览结果
export interface ImportPreview {
  sourceDir: string;
  targetDir: string;
  files: Array<{ name: string; sizeBytes: number }>;
  totalBytes: number;
  // 是否与模型目录在同一磁盘（决定硬链接是否可用）
  canHardlink: boolean;
}

// 导入执行结果
export interface ImportApplyResult {
  imported: string[];
  skipped: string[];
  failed: Array<{ name: string; error: string }>;
  targetDir: string;
  bytesWritten: number;
}

// 校验目录名安全（不用作路径穿越）
function safeFolderName(raw: string): string {
  const cleaned = raw.replace(/[<>:"|?*\\/]/g, '_').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error('invalid_folder_name');
  }
  return cleaned;
}

// 读取目录第一层的 .gguf 文件
async function listGgufFiles(sourceDir: string): Promise<Array<{ name: string; sizeBytes: number }>> {
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });
  const out: Array<{ name: string; sizeBytes: number }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.isSymbolicLink()) continue;
    if (!/\.gguf$/i.test(entry.name)) continue;
    const stat = await fs.stat(path.join(sourceDir, entry.name));
    out.push({ name: entry.name, sizeBytes: stat.size });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// 计算目标目录并做路径包含关系校验
function resolveTarget(sourceDir: string, modelsDir: string | null): { source: string; target: string } {
  if (!modelsDir || !path.isAbsolute(modelsDir)) {
    throw new Error('models_dir_unavailable');
  }
  if (!sourceDir || !path.isAbsolute(sourceDir)) {
    throw new Error('source_dir_invalid');
  }
  const source = path.resolve(sourceDir);
  const root = path.resolve(modelsDir);
  const target = path.resolve(root, safeFolderName(path.basename(source)));
  if (source === root || target === source || source.startsWith(target + path.sep) || target.startsWith(source + path.sep)) {
    // 若源目录已经是模型库直接子目录（同名位置）视为已入库
    if (source === target) {
      throw new Error('already_in_library');
    }
    throw new Error('overlapping_directories');
  }
  return { source, target };
}

// 导入预览
export async function previewModelImport(
  sourceDir: string,
  modelsDir: string | null,
): Promise<ImportPreview> {
  const { source, target } = resolveTarget(sourceDir, modelsDir);
  const stat = await fs.stat(source).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error('source_not_directory');
  }
  const files = await listGgufFiles(source);
  if (files.length === 0) {
    throw new Error('no_gguf_files');
  }
  const sourceDev = (await fs.stat(source)).dev;
  const rootDev = (await fs.stat(path.resolve(modelsDir as string))).dev;
  const totalBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
  return {
    sourceDir: source,
    targetDir: target,
    files,
    totalBytes,
    canHardlink: sourceDev === rootDev,
  };
}

// 复制到临时文件再原子改名，避免扫描器读到半拷贝文件
async function copyAtomically(from: string, to: string): Promise<void> {
  const tmp = `${to}.importing`;
  try {
    await fs.copyFile(from, tmp);
    await fs.rename(tmp, to);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw error;
  }
}

// 执行导入
export async function importModelFolder(
  sourceDir: string,
  modelsDir: string | null,
  mode: 'hardlink' | 'copy',
): Promise<ImportApplyResult> {
  const preview = await previewModelImport(sourceDir, modelsDir);
  const target = preview.targetDir;
  await fs.mkdir(target, { recursive: true });
  const imported: string[] = [];
  const skipped: string[] = [];
  const failed: Array<{ name: string; error: string }> = [];
  let bytesWritten = 0;

  for (const file of preview.files) {
    const src = path.join(preview.sourceDir, file.name);
    const dst = path.join(target, file.name);
    try {
      const exists = await fs.stat(dst).catch(() => null);
      if (exists && exists.size === file.sizeBytes) {
        skipped.push(file.name);
        continue;
      }
      let linked = false;
      if (mode === 'hardlink' && preview.canHardlink) {
        try {
          await fs.unlink(dst).catch(() => undefined);
          await fs.link(src, dst);
          linked = true;
        } catch {
          // 硬链接失败退回复制
        }
      }
      if (!linked) {
        await fs.unlink(dst).catch(() => undefined);
        await copyAtomically(src, dst);
        bytesWritten += file.sizeBytes;
      }
      imported.push(file.name);
    } catch (error) {
      failed.push({ name: file.name, error: error instanceof Error ? error.message.slice(0, 60) : 'failed' });
    }
  }

  return { imported, skipped, failed, targetDir: target, bytesWritten };
}
