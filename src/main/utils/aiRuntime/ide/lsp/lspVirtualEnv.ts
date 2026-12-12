/**
 * lspVirtualEnv — Python 语言服务器的虚拟环境激活覆盖。
 *
 * 语言服务器按 PATH 寻找解释器；未手工激活虚拟环境时需由宿主注入
 * `VIRTUAL_ENV` 并把虚拟环境的可执行目录前置到 PATH，诊断才会命中项目依赖。
 */

import fs from 'node:fs';
import path from 'node:path';

/** 候选虚拟环境目录名：优先 `.venv`，其次 `venv` */
const VENV_DIR_NAMES = ['.venv', 'venv'] as const;

/** 虚拟环境覆盖选项 */
export interface VirtualEnvOverlayOptions {
	/** 目标平台（默认当前平台，测试可覆盖） */
	platform?: NodeJS.Platform;
	/** 父进程 PATH（默认读取 process.env.PATH，测试可覆盖） */
	pathValue?: string | undefined;
}

/**
 * 解析目录下有效的 Python 虚拟环境：存在 `pyvenv.cfg` 才算激活目标。
 * @param dir 语言服务器工作目录
 * @returns 虚拟环境绝对路径；无有效环境时返回 undefined
 */
export function resolveVirtualEnvDir(dir: string): string | undefined {
	for (const name of VENV_DIR_NAMES) {
		const venv = path.join(dir, name);
		if (fs.existsSync(path.join(venv, 'pyvenv.cfg'))) {
			return venv;
		}
	}
	return undefined;
}

/**
 * 构建激活虚拟环境所需的环境变量覆盖（`VIRTUAL_ENV` + 前置 PATH）。
 * @param dir 语言服务器工作目录
 * @param options 平台与父 PATH 覆盖
 * @returns 覆盖变量；无有效虚拟环境时返回 undefined
 */
export function buildVirtualEnvOverlay(
	dir: string,
	options: VirtualEnvOverlayOptions = {},
): Record<string, string> | undefined {
	const venv = resolveVirtualEnvDir(dir);
	if (!venv) {
		return undefined;
	}
	const platform = options.platform ?? process.platform;
	const bin = path.join(venv, platform === 'win32' ? 'Scripts' : 'bin');
	const parentPath = options.pathValue ?? process.env.PATH;
	const entries = parentPath ? [bin, parentPath] : [bin];
	// info 分隔符按目标平台决定，避免跨平台单测与实际 spawn 口径漂移
	const delimiter = platform === 'win32' ? ';' : ':';
	return { VIRTUAL_ENV: venv, PATH: entries.join(delimiter) };
}
