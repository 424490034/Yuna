/**
 * managedJreInstaller — 托管 JRE 的下载与落位。
 *
 * 与语言服务器同一套下载 / 校验 / 原子落位流程；解包后剥离归档顶层目录。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { aiLogger } from '../../../logger';
import type { LspInstallDeps } from './lspInstallDeps';
import { removeQuietly } from './lspDownload';
import type { DownloadProgress } from './lspDownload';
import { checkDiskSpace } from './lspDownload';
import { jreArchiveKind, jreDownloadUrl, jrePlatformKey, MANAGED_JRE_MAJOR } from './managedJre';
import { jreInstallDirUnder, languageServersRootUnder } from './lspInstallPaths';

/** 托管 JRE 预估占用（下载包 + 解压膨胀） */
const JRE_ESTIMATED_BYTES = 180 * 1024 * 1024;

/** JRE 安装入参 */
export interface InstallJreInput {
	/** userData 目录 */
	userDataDir: string;
	/** 安装依赖 */
	deps: LspInstallDeps;
	/** 平台（缺省取运行值） */
	platform?: string;
	/** 架构（缺省取运行值） */
	arch?: string;
	/** 进度回调 */
	onProgress?: (progress: DownloadProgress) => void;
}

/**
 * 确保托管 JRE 就位，返回 JRE 安装目录。
 * 已存在时直接复用（幂等），不重复下载。
 */
export async function ensureManagedJre(input: InstallJreInput): Promise<string> {
	const platform = input.platform ?? process.platform;
	const arch = input.arch ?? process.arch;
	const jreDir = jreInstallDirUnder(input.userDataDir, jrePlatformKey(platform, arch), String(MANAGED_JRE_MAJOR));
	try {
		await fsp.access(jreDir);
		return jreDir;
	} catch {
		// info 未安装：继续走下载流程
	}
	const disk = await checkDiskSpace(jreDir, JRE_ESTIMATED_BYTES);
	if (!disk.ok) {
		throw new Error(disk.reason ?? '磁盘空间不足，无法下载 Java 运行时');
	}
	const tmpRoot = path.join(languageServersRootUnder(input.userDataDir), 'runtime', `.tmp-jre-${Date.now()}`);
	const archivePath = path.join(tmpRoot, jreArchiveKind(platform) === 'zip' ? 'jre.zip' : 'jre.tar.gz');
	try {
		await fsp.mkdir(tmpRoot, { recursive: true });
		await input.deps.download(jreDownloadUrl(platform, arch), archivePath, input.onProgress);
		const extractDir = path.join(tmpRoot, 'extract');
		if (jreArchiveKind(platform) === 'zip') {
			// info Windows 的 JRE zip 带单一顶层目录（jdk-21.x+y-jre/），需折叠
			await input.deps.extractZip(archivePath, extractDir, true);
		} else {
			await input.deps.extractTarGz(archivePath, extractDir, true);
		}
		await removeQuietly(jreDir);
		await fsp.mkdir(path.dirname(jreDir), { recursive: true });
		await fsp.rename(extractDir, jreDir);
		aiLogger.info(`[ide-lsp] 托管 JRE 安装完成：${jreDir}`);
		return jreDir;
	} finally {
		await removeQuietly(tmpRoot);
	}
}
