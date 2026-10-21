/**
 * endpointCore — 守护进程本地端点的解析与端口文件读写。
 *
 * 端点形态按平台选择：
 * - POSIX：Unix domain socket（文件系统实体，可被看门狗检测删除）
 * - Windows：回环 TCP（Node 无法创建命名管道服务端），端口写入端口文件
 *
 * 端点由作用域目录唯一决定：所有进程按同一规则推导出同一端点。
 */

import fs from 'node:fs';
import path from 'node:path';

/** 守护进程端点 */
export type DaemonEndpoint =
	| { kind: 'unix'; path: string }
	| { kind: 'tcp'; host: string; port: number; portFile: string };

/** 回环主机名 */
const LOOPBACK_HOST = '127.0.0.1';

/**
 * 解析作用域对应的守护进程端点。
 * @param runtimeDir 作用域运行时目录
 * @param platform 目标平台
 * @returns 端点描述（TCP 形态的端口在监听后回填）
 */
export function resolveDaemonEndpoint(
	runtimeDir: string,
	platform: NodeJS.Platform = process.platform,
): DaemonEndpoint {
	if (platform === 'win32') {
		return {
			kind: 'tcp',
			host: LOOPBACK_HOST,
			port: 0,
			portFile: path.join(runtimeDir, 'port'),
		};
	}
	return { kind: 'unix', path: path.join(runtimeDir, 'broker.sock') };
}

/**
 * 读取端口文件中的端口号。
 * @param portFile 端口文件路径
 * @returns 端口号；文件缺失或内容非法时为 null
 */
export function readEndpointPort(portFile: string): number | null {
	try {
		const raw = fs.readFileSync(portFile, 'utf8').trim();
		const port = Number(raw);
		if (!Number.isInteger(port) || port < 1 || port > 65535) {
			return null;
		}
		return port;
	} catch {
		// info 端口文件缺失或不可读：视为端点尚未就绪
		return null;
	}
}

/**
 * 写入端口文件。
 * @param portFile 端口文件路径
 * @param port 端口号
 */
export function writeEndpointPort(portFile: string, port: number): void {
	fs.writeFileSync(portFile, String(port), { encoding: 'utf8', mode: 0o600 });
}

/**
 * 删除端口文件（忽略不存在）。
 * @param portFile 端口文件路径
 */
export function removeEndpointPort(portFile: string): void {
	try {
		fs.rmSync(portFile, { force: true });
	} catch {
		// info 文件已被移除：删除操作视为完成
	}
}
