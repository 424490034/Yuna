/**
 * lspInstallDeps — 安装流程的外部依赖集合（便于单测注入替身）。
 */
import { extractTarGz, extractZip } from './lspArchive';
import { downloadFile, fetchChecksum } from './lspDownload';
import type { DownloadProgress } from './lspDownload';

/** 安装依赖 */
export interface LspInstallDeps {
	/** 下载文件 */
	download: (url: string, destPath: string, onProgress?: (progress: DownloadProgress) => void) => Promise<void>;
	/** 拉取官方校验值（可能返回 null） */
	fetchChecksum: (url: string) => Promise<string | null>;
	/** 解包 tar.gz */
	extractTarGz: (archivePath: string, destDir: string, stripRoot: boolean) => Promise<void>;
	/** 解包 zip（stripRoot 为真时折叠单一顶层目录） */
	extractZip: (archivePath: string, destDir: string, stripRoot: boolean) => Promise<void>;
}

/** 默认依赖（真实实现） */
export function createDefaultInstallDeps(): LspInstallDeps {
	return { download: downloadFile, fetchChecksum, extractTarGz, extractZip };
}
