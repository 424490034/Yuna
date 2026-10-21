/**
 * brokerPath — 守护进程脚本路径解析。
 *
 * 开发期：脚本在构建产物目录内（`dist-electron/daemon/brokerEntry.js`）。
 * 生产期：脚本随应用打包为 extraResources，落在 `resources/daemon/` 下。
 */

import fs from 'node:fs';
import path from 'node:path';

/** 构建产物内的守护进程脚本相对路径 */
const BUILT_RELATIVE_PATH = path.join('dist-electron', 'daemon', 'brokerEntry.js');

/** 打包资源内的守护进程脚本相对路径 */
const PACKAGED_RELATIVE_PATH = path.join('daemon', 'brokerEntry.js');

/**
 * 解析守护进程脚本路径。
 * @param appRoot 应用根目录（开发期为仓库根，生产期为 resources 根）
 * @param isPackaged 是否为打包形态
 * @returns 脚本路径
 */
export function resolveBrokerScriptPathIn(appRoot: string, isPackaged: boolean): string {
	if (isPackaged) {
		return path.join(appRoot, PACKAGED_RELATIVE_PATH);
	}
	return path.join(appRoot, BUILT_RELATIVE_PATH);
}

/**
 * 解析守护进程脚本路径（按当前运行形态）。
 * @param appRoot 应用根目录（缺省为当前工作目录）
 * @param isPackaged 是否为打包形态（缺省按环境变量推断）
 * @returns 脚本路径
 */
export function resolveBrokerScriptPath(
	appRoot: string = process.cwd(),
	isPackaged: boolean = process.env.NODE_ENV === 'production',
): string {
	return resolveBrokerScriptPathIn(appRoot, isPackaged);
}

/**
 * 校验守护进程脚本是否存在。
 * @param scriptPath 脚本路径
 * @returns 是否存在
 */
export function isBrokerScriptPresent(scriptPath: string): boolean {
	try {
		return fs.existsSync(scriptPath);
	} catch {
		// info 路径不可访问：按缺失处理
		return false;
	}
}
