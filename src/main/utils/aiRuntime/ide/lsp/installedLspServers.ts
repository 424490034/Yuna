/**
 * installedLspServers — 已安装并启用的下载型语言服务器 → 配置源。
 *
 * 只汇入「已安装 + 已启用 + 总开关打开」的条目；构造不出启动配置（如缺托管 JRE）的条目跳过，
 * 不影响其它语言（失败隔离）。
 *
 * TypeScript 下载走后，会遮蔽内置 TS 通道，避免同一语言启动两个服务器的双通道冲突。
 */
import { app } from 'electron';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { readInstallState, isServerUsable, serverStateOf } from './lspInstallState';
import { jreInstallDirUnder, serverInstallDirUnder, stateFileUnder } from './lspInstallPaths';
import { LSP_SERVER_REGISTRY } from './lspServerRegistry';
import { findLauncherJar } from './lspJavaCommand';
import { jrePlatformKey, MANAGED_JRE_MAJOR } from './managedJre';
import { buildScopedConfig } from './lspServerCommands';

/** 汇入配置时的 serverId 前缀（与插件来源区分） */
export const DOWNLOADED_SERVER_PREFIX = 'downloaded:';

/** 下载型 TypeScript 会覆盖的内置 TS 服务器键 */
const BUILTIN_TYPESCRIPT_SERVERS = [
  'plugin:yuna-builtin:typescript',
  'plugin:yuna-builtin:typescript-native',
] as const;

/**
 * 合并内置/插件配置与下载型配置。
 * 下载型 TypeScript 存在时移除内置 TS 服务器，保证同一语言只保留一套主服务器。
 */
export function mergeDownloadedLspConfigs(
  base: Record<string, ScopedLspServerConfig>,
  downloaded: Record<string, ScopedLspServerConfig>,
): Record<string, ScopedLspServerConfig> {
  const merged = { ...base, ...downloaded };
  if (downloaded[`${DOWNLOADED_SERVER_PREFIX}typescript`]) {
    for (const key of BUILTIN_TYPESCRIPT_SERVERS) {
      delete merged[key];
    }
  }
  return merged;
}

/** 收集已安装并启用的下载型语言服务器配置 */
export async function collectInstalledLspServers(
	userDataDir: string,
	platform = process.platform,
	arch = process.arch
): Promise<Record<string, ScopedLspServerConfig>> {
	const state = await readInstallState(stateFileUnder(userDataDir));
	const merged: Record<string, ScopedLspServerConfig> = {};
	if (!state.enabled) {
		return merged;
	}
	for (const entry of LSP_SERVER_REGISTRY) {
		if (!isServerUsable(state, entry.id)) {
			continue;
		}
		const installed = serverStateOf(state, entry.id);
		const installDir = serverInstallDirUnder(userDataDir, entry.id, installed.version);
		const isJava = entry.managedRuntime === 'jre';
		const launcherJar = isJava && entry.launcherGlob ? await findLauncherJar(installDir, entry.launcherGlob) : null;
		const config = buildScopedConfig({
			entry,
			installDir,
			platform,
			launcherJar,
			jreDir: isJava ? jreInstallDirUnder(userDataDir, jrePlatformKey(platform, arch), String(MANAGED_JRE_MAJOR)) : undefined,
		});
		if (config) {
			merged[`${DOWNLOADED_SERVER_PREFIX}${entry.id}`] = config;
		}
	}
	return merged;
}

/** 生效配置入口：在插件四层合并结果上叠加下载型来源 */
export async function mergeDownloadedLspServers(
	base: Record<string, ScopedLspServerConfig>
): Promise<Record<string, ScopedLspServerConfig>> {
	try {
		const downloaded = await collectInstalledLspServers(app.getPath('userData'));
		return mergeDownloadedLspConfigs(base, downloaded);
	} catch {
		// info 状态文件不可读时不影响插件来源的既有能力
		return base;
	}
}
