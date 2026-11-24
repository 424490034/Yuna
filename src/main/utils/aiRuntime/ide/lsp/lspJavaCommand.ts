/**
 * lspJavaCommand — Eclipse JDT LS 的启动参数组装。
 *
 * 关键点：
 * - java 一律取托管 JRE 的绝对路径（不读系统 PATH）；
 * - equinox launcher jar 的版本号随包变化，不可硬编码，解包后扫描目录动态定位；
 * - configuration 需按平台选择 config_win / config_mac / config_linux。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { LspStampCache, readFileStamp, stampKeyOf } from './lspStampCache';

/** JDT LS 启动规格 */
export interface JdtLaunchSpec {
	/** java 可执行文件绝对路径 */
	command: string;
	/** 完整启动参数 */
	args: string[];
}

/** 按平台取 configuration 目录名 */
export function jdtConfigDirName(platform: string = process.platform): string {
	if (platform === 'win32') {
		return 'config_win';
	}
	if (platform === 'darwin') {
		return 'config_mac';
	}
	return 'config_linux';
}

/** 组装 JDT LS 启动参数（纯函数） */
export function buildJdtLaunchSpec(input: {
	javaExecutable: string;
	launcherJar: string;
	configurationDir: string;
	dataDir: string;
}): JdtLaunchSpec {
	return {
		command: input.javaExecutable,
		args: [
			'-Declipse.application=org.eclipse.jdt.ls.core.id1',
			'-Dosgi.bundles.defaultStartLevel=4',
			'-Declipse.product=org.eclipse.jdt.ls.core.product',
			'-Dlog.level=ALL',
			'-Xmx1G',
			// info JDK 21 上 JDT LS 需要放开系统模块与两处反射（官方启动命令必备项）
			'--add-modules=ALL-SYSTEM',
			'--add-opens',
			'java.base/java.util=ALL-UNNAMED',
			'--add-opens',
			'java.base/java.lang=ALL-UNNAMED',
			'-jar',
			input.launcherJar,
			'-configuration',
			input.configurationDir,
			'-data',
			input.dataDir,
		],
	};
}

/** 把「仅含 * 通配符」的文件名模式编译为正则（其余字符一律转义） */
function fileNamePatternToRegExp(pattern: string): RegExp {
	const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, (ch) => (ch === '*' ? '.*' : '\\' + ch));
	return new RegExp('^' + escaped + '$');
}

/** launcher jar 定位结果缓存（按目录 mtime+size 与命中文件指纹失效） */
const launcherCache = new LspStampCache<{ jarPath: string | null; jarStampKey: string }>(64);

/**
 * 由 glob（如 plugins/org.eclipse.equinox.launcher_*.jar）在安装目录中定位 launcher jar。
 *
 * 注意：模式中的 * 是通配符，不能当作字面前缀——launcher jar 的文件名带随包变化的版本号，
 * 若按字面前缀匹配（把 launcher_*.jar 当固定后缀串），真实文件名永远无法命中。
 */
export async function findLauncherJar(installDir: string, globPattern: string): Promise<string | null> {
	const sepIndex = Math.max(globPattern.lastIndexOf('/'), globPattern.lastIndexOf('\\'));
	const dirPart = sepIndex >= 0 ? globPattern.slice(0, sepIndex) : '';
	const filePattern = sepIndex >= 0 ? globPattern.slice(sepIndex + 1) : globPattern;
	const dir = path.join(installDir, dirPart);
	const cacheKey = `${path.resolve(dir)}\0${filePattern}`;
	const dirStamp = await readFileStamp(dir);
	const cached = launcherCache.get(cacheKey, stampKeyOf(dirStamp));
	if (cached) {
		if (cached.jarPath === null) {
			return null;
		}
		// info 命中缓存后再核对命中文件自身指纹，文件被替换时重新扫描
		const jarStamp = await readFileStamp(cached.jarPath);
		if (jarStamp && stampKeyOf(jarStamp) === cached.jarStampKey) {
			return cached.jarPath;
		}
		launcherCache.delete(cacheKey);
	}
	if (!dirStamp) {
		// info 目录不可读时不写缓存，目录出现或权限恢复后仍可重试
		return null;
	}
	try {
		const entries = await fs.readdir(dir);
		const matcher = fileNamePatternToRegExp(filePattern);
		const matched = entries.filter((name) => matcher.test(name)).sort();
		// info 存在多版本 launcher 时取字典序最后一个（版本号最大的近似取法）；由实跑校验包内唯一性
		const jarPath = matched.length > 0 ? path.join(dir, matched[matched.length - 1]!) : null;
		const jarStampKey = jarPath ? stampKeyOf(await readFileStamp(jarPath)) : '';
		launcherCache.set(cacheKey, stampKeyOf(dirStamp), { jarPath, jarStampKey });
		return jarPath;
	} catch {
		launcherCache.delete(cacheKey);
		return null;
	}
}
