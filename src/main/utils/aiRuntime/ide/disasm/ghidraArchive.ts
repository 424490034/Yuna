import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { open as openZip } from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';

import { isSafeArchiveEntry } from '../lsp/lspArchive';
import { DisasmUnavailableError } from './errors';
import { GHIDRA_MIN_VERSION, isGhidraInstallDir } from './ghidraInstall';

/** 写入单个条目，目录仅建目录 */
async function writeEntry(zipFile: ZipFile, entry: Entry, destDir: string): Promise<void> {
  if (!isSafeArchiveEntry(entry.fileName)) {
    throw new Error(`archive entry path is unsafe: ${entry.fileName}`);
  }
  const target = path.join(destDir, entry.fileName);
  if (entry.fileName.endsWith('/')) {
    await fsp.mkdir(target, { recursive: true });
    return;
  }
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await new Promise<void>((resolve, reject) => {
    zipFile.openReadStream(entry, (error, readStream) => {
      if (error || !readStream) {
        reject(error ?? new Error(`failed to read archive entry: ${entry.fileName}`));
        return;
      }
      pipeline(readStream, fs.createWriteStream(target)).then(resolve, reject);
    });
  });
}

/** 逐条目流式解包 zip，避免一次性载入大归档 */
async function extractZip(archivePath: string, destDir: string): Promise<void> {
  await fsp.mkdir(destDir, { recursive: true });
  await new Promise<void>((resolve, reject) => {
    openZip(archivePath, { lazyEntries: true }, (error, zipFile) => {
      if (error || !zipFile) {
        reject(error ?? new Error('failed to parse zip archive'));
        return;
      }
      zipFile.on('error', reject);
      zipFile.on('end', resolve);
      zipFile.on('entry', (entry) => {
        writeEntry(zipFile, entry, destDir).then(
          () => zipFile.readEntry(),
          (writeError: unknown) =>
            reject(writeError instanceof Error ? writeError : new Error(String(writeError))),
        );
      });
      zipFile.readEntry();
    });
  });
}

/** 列出目录下的子目录 */
function childDirs(parent: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(parent);
  } catch {
    return [];
  }
  return names
    .map((name) => path.join(parent, name))
    .filter((candidate) => {
      try {
        return fs.statSync(candidate).isDirectory();
      } catch {
        return false;
      }
    });
}

/** 提取归档说明的安装根目录 */
function locateInstallRoot(extractDir: string): string | undefined {
  if (isGhidraInstallDir(extractDir)) {
    return extractDir;
  }
  return childDirs(extractDir).find((candidate) => isGhidraInstallDir(candidate));
}

/** 从用户提供的归档安装到受管目录，失败时明确报错 */
export async function installGhidraFromArchive(options: {
  /** 用户提供的 Ghidra 归档路径 */
  archivePath: string;
  /** 目标受管安装目录 */
  targetDir: string;
}): Promise<string> {
  const target = path.resolve(options.targetDir);
  const parent = path.dirname(target);
  await fsp.mkdir(parent, { recursive: true });
  const temporary = await fsp.mkdtemp(path.join(parent, '.ghidra-install-'));
  try {
    await extractZip(options.archivePath, temporary);
    const root = locateInstallRoot(temporary);
    if (!root) {
      throw new DisasmUnavailableError(
        `Ghidra archive does not contain a Ghidra ${GHIDRA_MIN_VERSION}+ install with PyGhidra`,
      );
    }
    await fsp.rm(target, { recursive: true, force: true });
    await fsp.rename(root, target);
    return target;
  } catch (error) {
    if (error instanceof DisasmUnavailableError) {
      throw error;
    }
    throw new DisasmUnavailableError(
      `Ghidra managed install failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await fsp.rm(temporary, { recursive: true, force: true });
  }
}
