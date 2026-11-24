/**
 * lspInstallService — 语言服务器安装编排。
 *
 * 流程：Node 兼容校验 → 磁盘预检 → 下载到临时目录 → 官方校验值比对 → 解包 → 原子落位 → 状态落库。
 * 任一步失败：清理临时目录、状态标记 failed 并保留可重试性（下次安装直接重来）。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { checkDiskSpace, removeQuietly, verifyChecksum } from './lspDownload';
import type { DownloadProgress } from './lspDownload';
import { createDefaultInstallDeps } from './lspInstallDeps';
import type { LspInstallDeps } from './lspInstallDeps';
import { readInstallState, serverStateOf, upsertServerState, writeInstallState } from './lspInstallState';
import { languageServersRootUnder, serverInstallDirUnder, stateFileUnder } from './lspInstallPaths';
import { checkNodeVersion } from './lspRuntimeCompat';
import { readFileStamp, stampKeyOf } from './lspStampCache';
import { getRegistryEntry, resolveDownloadUrl } from './lspServerRegistry';
import type { LspRegistryEntry } from './lspServerRegistry';
import type { LspServerId, LspServerInstallState } from './lspServerTypes';
import { ensureManagedJre } from './managedJreInstaller';
import { resolveInRoot } from '../../../nodeServer/server/ideAsync/workspacePath';

/** 安装入参 */
export interface InstallServerOptions {
	/** userData 目录 */
	userDataDir: string;
	/** 进度回调 */
	onProgress?: (progress: DownloadProgress) => void;
	/** 平台（缺省取运行值） */
	platform?: string;
	/** 架构（缺省取运行值） */
	arch?: string;
	/** 安装依赖（缺省真实实现；单测注入替身） */
	deps?: LspInstallDeps;
}

/** 按标识安装语言服务器 */
export async function installLspServer(id: LspServerId, options: InstallServerOptions): Promise<LspServerInstallState> {
	const entry = getRegistryEntry(id);
	if (!entry) {
		throw new Error(`未知语言服务器：${id}`);
	}
	return installFromEntry(entry, options);
}

/** 按注册项安装（可注入自定义注册项，便于单测覆盖版本与分发形态分支） */
export async function installFromEntry(
	entry: LspRegistryEntry,
	options: InstallServerOptions
): Promise<LspServerInstallState> {
	const deps = options.deps ?? createDefaultInstallDeps();
	const platform = options.platform ?? process.platform;
	const arch = options.arch ?? process.arch;
	const statePath = stateFileUnder(options.userDataDir);
	const nodeCheck = checkNodeVersion(entry.minNodeVersion);
	if (!nodeCheck.ok) {
		throw new Error(nodeCheck.reason ?? 'Node 版本不满足要求');
	}
	if (!entry.autoDownload) {
		throw new Error('该语言服务器无官方分发，请通过插件或设置自行提供');
	}
	const installDir = serverInstallDirUnder(options.userDataDir, entry.id, entry.version);
	const existing = serverStateOf(await readInstallState(statePath), entry.id);
	if (existing.status === 'installed' && existing.version === entry.version && existing.installStamp) {
		const currentStamp = stampKeyOf(await readFileStamp(installDir));
		// info 安装目录指纹与上次一致说明产物完好，重复安装直接复用，避免重复下载
		if (currentStamp && currentStamp === existing.installStamp) {
			return existing;
		}
	}
	const url = resolveDownloadUrl(entry, `${platform}-${arch}`);
	if (!url) {
		throw new Error('当前平台无可用下载地址');
	}
	const disk = await checkDiskSpace(path.dirname(installDir), entry.estimatedBytes);
	if (!disk.ok) {
		throw new Error(disk.reason ?? '磁盘空间不足，无法下载语言服务器');
	}
	await writeServerStatus(statePath, { id: entry.id, version: entry.version, status: 'installing', enabled: false });
	const tmpRoot = path.join(languageServersRootUnder(options.userDataDir), entry.id, `.tmp-${Date.now()}`);
	const archivePath = path.join(tmpRoot, entry.archive === 'zip' ? 'archive.zip' : 'archive.tar.gz');
	try {
		await fsp.mkdir(tmpRoot, { recursive: true });
		await deps.download(url, archivePath, options.onProgress);
		if (entry.checksumUrl) {
			const expected = await deps.fetchChecksum(entry.checksumUrl);
			// info 官方校验值缺失时跳过（不因校验源不可达而阻断安装）
			if (expected) {
				await verifyChecksum(archivePath, expected);
			}
		}
		const extractDir = path.join(tmpRoot, 'extract');
		if (entry.archive === 'zip') {
			await deps.extractZip(archivePath, extractDir, entry.stripRoot);
		} else {
			await deps.extractTarGz(archivePath, extractDir, entry.stripRoot);
		}
		await removeQuietly(installDir);
		await fsp.mkdir(path.dirname(installDir), { recursive: true });
		await fsp.rename(extractDir, installDir);
	} catch (error: unknown) {
		await removeQuietly(tmpRoot);
		const message = error instanceof Error ? error.message : String(error);
		await writeServerStatus(statePath, { id: entry.id, version: entry.version, status: 'failed', enabled: false, error: message });
		throw error;
	}
	await removeQuietly(tmpRoot);
	if (entry.managedRuntime === 'jre') {
		await ensureManagedJre({
			userDataDir: options.userDataDir,
			deps,
			platform,
			arch,
			onProgress: options.onProgress,
		});
	}
	return writeServerStatus(statePath, {
		id: entry.id,
		version: entry.version,
		status: 'installed',
		enabled: true,
		installedAt: Date.now(),
		installStamp: stampKeyOf(await readFileStamp(installDir)),
	});
}

/** 卸载语言服务器（删除其全部版本目录并复位状态；JDT LS 的工作区缓存随目录一并清理） */
export async function uninstallLspServer(id: LspServerId, userDataDir: string): Promise<void> {
	// info 防御性兜底：id 来自进程间调用，越界形态（../ 等）直接拒绝，禁止删除托管目录之外的内容
	const target = resolveInRoot(languageServersRootUnder(userDataDir), id);
	if (!target || target === languageServersRootUnder(userDataDir)) {
		throw new Error(`非法的语言服务器标识：${id}`);
	}
	await removeQuietly(target);
	await writeServerStatus(stateFileUnder(userDataDir), {
		id,
		version: '',
		status: 'not-installed',
		enabled: false,
	});
}

/** 写入单个服务器状态并返回最新条目 */
async function writeServerStatus(
	statePath: string,
	patch: LspServerInstallState
): Promise<LspServerInstallState> {
	const state = await readInstallState(statePath);
	const next = upsertServerState(state, patch);
	await writeInstallState(statePath, next);
	return next.servers[patch.id]!;
}
