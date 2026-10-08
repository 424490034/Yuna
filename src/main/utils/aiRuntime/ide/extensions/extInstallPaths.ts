/**
 * extInstallPaths — 扩展安装目录解析。
 *
 * 全部安装产物落在 `userData/extensions/<publisher>.<name>/<version>/` 下，不进打包环境；
 * 路径拼接的纯函数抽为 `*Under` 形式，便于单测（不含 electron 依赖）。
 */
import path from 'node:path';
import { app } from 'electron';

/** 扩展根目录名 */
export const EXTENSIONS_DIR = 'extensions';

/** 扩展注册表文件名（与安装目录同级） */
export const EXTENSIONS_REGISTRY_FILE = 'extensions.json';

/** 扩展根目录（userData 下） */
export function extensionsRootUnder(userDataDir: string): string {
	return path.join(userDataDir, EXTENSIONS_DIR);
}

/** 某扩展的版本目录集合（`<root>/<id>`） */
export function extensionDirUnder(userDataDir: string, id: string): string {
	return path.join(extensionsRootUnder(userDataDir), id);
}

/** 某扩展某版本的安装目录 */
export function extensionVersionDirUnder(userDataDir: string, id: string, version: string): string {
	return path.join(extensionDirUnder(userDataDir, id), version);
}

/** 扩展注册表文件路径（`userData/extensions.json`） */
export function registryFileUnder(userDataDir: string): string {
	return path.join(userDataDir, EXTENSIONS_REGISTRY_FILE);
}

/** 扩展根目录（真实运行时） */
export function extensionsRoot(): string {
	return extensionsRootUnder(app.getPath('userData'));
}

/** 扩展注册表文件路径（真实运行时） */
export function registryFilePath(): string {
	return registryFileUnder(app.getPath('userData'));
}

/** 某扩展某版本的安装目录（真实运行时） */
export function extensionVersionDir(id: string, version: string): string {
	return extensionVersionDirUnder(app.getPath('userData'), id, version);
}
