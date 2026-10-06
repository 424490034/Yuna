/**
 * lspInstallPaths — 语言服务器安装目录解析。
 *
 * 全部安装产物落在 `userData/language-servers/` 下，**不进打包环境**；
 * 路径拼接的纯函数抽为 `*Under` 形式，便于单测（不含 electron 依赖）。
 */
import path from 'node:path';
import { app } from 'electron';
import type { LspServerId } from './lspServerTypes';

/** 语言服务器根目录名 */
export const LANGUAGE_SERVERS_DIR = 'language-servers';

/** 托管运行时目录名 */
export const RUNTIME_DIR = 'runtime';

/** 语言服务器根目录（userData 下） */
export function languageServersRootUnder(userDataDir: string): string {
	return path.join(userDataDir, LANGUAGE_SERVERS_DIR);
}

/** 某语言服务器某版本的安装目录 */
export function serverInstallDirUnder(userDataDir: string, id: LspServerId, version: string): string {
	return path.join(languageServersRootUnder(userDataDir), id, version);
}

/** 安装状态文件路径 */
export function stateFileUnder(userDataDir: string): string {
	return path.join(languageServersRootUnder(userDataDir), 'state.json');
}

/** 托管 JRE 安装目录 */
export function jreInstallDirUnder(userDataDir: string, platform: string, version: string): string {
	return path.join(languageServersRootUnder(userDataDir), RUNTIME_DIR, 'jre', platform, version);
}

/** 语言服务器根目录（真实运行时） */
export function languageServersRoot(): string {
	return languageServersRootUnder(app.getPath('userData'));
}

/** 某语言服务器某版本的安装目录（真实运行时） */
export function serverInstallDir(id: LspServerId, version: string): string {
	return serverInstallDirUnder(app.getPath('userData'), id, version);
}

/** 安装状态文件路径（真实运行时） */
export function stateFilePath(): string {
	return stateFileUnder(app.getPath('userData'));
}

/** 托管 JRE 安装目录（真实运行时） */
export function jreInstallDir(platform: string, version: string): string {
	return jreInstallDirUnder(app.getPath('userData'), platform, version);
}
