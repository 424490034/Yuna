/**
 * lspArchive — 语言服务器归档解包（tar.gz / zip）。
 *
 * 安全约束：拒绝绝对路径与 `..` 路径穿越（zip-slip），拒绝空字节文件名。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { extract } from 'tar';
import { fromBuffer } from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';

/** 归档条目名是否安全（拒绝绝对路径、路径穿越与空字节） */
export function isSafeArchiveEntry(entryPath: string): boolean {
	if (!entryPath || entryPath.includes('\0')) {
		return false;
	}
	const normalized = entryPath.replace(/\\/g, '/');
	if (normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized)) {
		return false;
	}
	return !normalized.split('/').includes('..');
}

/** 解包 tar.gz（stripRoot 为真时剥离唯一顶层目录） */
export async function extractTarGz(archivePath: string, destDir: string, stripRoot: boolean): Promise<void> {
	await fsp.mkdir(destDir, { recursive: true });
	await extract({ file: archivePath, cwd: destDir, strip: stripRoot ? 1 : 0 });
}

/**
 * 折叠单一顶层目录：解包后若目标目录下仅有一个子目录，则把其内容上移一层。
 * 用于 zip 形态的归档（tar 形态由 `tar` 的 strip 选项完成同等处理）。
 */
export async function collapseSingleRootDir(destDir: string): Promise<boolean> {
	const entries = await fsp.readdir(destDir, { withFileTypes: true });
	if (entries.length !== 1 || !entries[0].isDirectory()) {
		return false;
	}
	const root = path.join(destDir, entries[0].name);
	const children = await fsp.readdir(root);
	for (const child of children) {
		await fsp.rename(path.join(root, child), path.join(destDir, child));
	}
	await fsp.rm(root, { recursive: true, force: true });
	return true;
}

/** 解包 zip（逐条目校验路径后写盘；stripRoot 为真时折叠单一顶层目录） */
export async function extractZip(archivePath: string, destDir: string, stripRoot = false): Promise<void> {
	const buffer = await fsp.readFile(archivePath);
	await fsp.mkdir(destDir, { recursive: true });
	await new Promise<void>((resolve, reject) => {
		fromBuffer(buffer, { lazyEntries: true }, (error, zipFile) => {
			if (error || !zipFile) {
				reject(error ?? new Error('ZIP 解析失败'));
				return;
			}
			zipFile.on('error', reject);
			zipFile.on('end', () => resolve());
			zipFile.on('entry', (entry) => {
				handleZipEntry(zipFile, entry, destDir).then(
					() => zipFile.readEntry(),
					(err: unknown) => reject(err instanceof Error ? err : new Error(String(err)))
				);
			});
			zipFile.readEntry();
		});
	});
	if (stripRoot) {
		await collapseSingleRootDir(destDir);
	}
}

/** 写入单个 zip 条目（目录仅建目录） */
async function handleZipEntry(zipFile: ZipFile, entry: Entry, destDir: string): Promise<void> {
	if (!isSafeArchiveEntry(entry.fileName)) {
		throw new Error(`归档条目路径非法：${entry.fileName}`);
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
				reject(error ?? new Error(`读取条目失败：${entry.fileName}`));
				return;
			}
			pipeline(readStream, fs.createWriteStream(target)).then(resolve, reject);
		});
	});
}
