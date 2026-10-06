/**
 * managedJre — 产品托管的 JRE（Java 语言服务器的运行时前置）。
 *
 * 设计约束：JRE 由产品随 Java 语言服务器一并下载并托管，用户永远不需要安装 JDK；
 * 运行时从托管目录解析 `java` 绝对路径，**不读系统 PATH**（避免受用户环境影响）。
 */
import path from 'node:path';
import { existsSync } from 'node:fs';

/** 托管 JRE 主版本（JDT LS 依赖的 LTS） */
export const MANAGED_JRE_MAJOR = 21;

/** Adoptium API 的 OS 标识 */
export function adoptiumOs(platform: string = process.platform): string {
	if (platform === 'win32') {
		return 'windows';
	}
	if (platform === 'darwin') {
		return 'mac';
	}
	return 'linux';
}

/** Adoptium API 的架构标识 */
export function adoptiumArch(arch: string = process.arch): string {
	return arch === 'arm64' ? 'aarch64' : 'x64';
}

/** 归档形态（Windows 为 zip，其余为 tar.gz） */
export function jreArchiveKind(platform: string = process.platform): 'zip' | 'tar.gz' {
	return platform === 'win32' ? 'zip' : 'tar.gz';
}

/** 平台标识（用于安装目录分层） */
export function jrePlatformKey(platform: string = process.platform, arch: string = process.arch): string {
	return `${platform}-${arch}`;
}

/** 托管 JRE 下载地址（Adoptium 官方 API，自动重定向到对应归档） */
export function jreDownloadUrl(platform: string = process.platform, arch: string = process.arch): string {
	return `https://api.adoptium.net/v3/binary/latest/${MANAGED_JRE_MAJOR}/ga/${adoptiumOs(platform)}/${adoptiumArch(arch)}/jre/hotspot/normal/eclipse`;
}

/** java 可执行文件在 JRE 安装目录中的相对路径 */
export function javaExecutableRelativePath(platform: string = process.platform): string {
	return platform === 'win32' ? path.join('bin', 'java.exe') : path.join('bin', 'java');
}

/** 解析托管 JRE 的 java 绝对路径；不存在时返回 null（不回落系统 PATH） */
export function resolveJavaExecutable(jreDir: string, platform: string = process.platform): string | null {
	const candidate = path.join(jreDir, javaExecutableRelativePath(platform));
	try {
		return existsSync(candidate) ? candidate : null;
	} catch {
		return null;
	}
}
