/**
 * processTree — 进程树终止（跨平台）。
 *
 * 服务命令经 cmd.exe / bash 承载时，真实命令是孙进程：只终止直接子进程
 * 会留下孙进程继续占用端口。Windows 走 taskkill /T（按进程树终止），
 * POSIX 走进程组终止（子进程需以 detached 方式自成组，见 serviceSpawn）。
 */

import { spawn } from 'node:child_process';

/**
 * 终止进程树。
 * @param pid 进程标识
 * @returns 是否发起了终止
 */
export function killProcessTree(pid: number | undefined): boolean {
	if (!pid || pid <= 0) {
		return false;
	}
	if (process.platform === 'win32') {
		try {
			const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
				stdio: 'ignore',
				windowsHide: true,
			});
			killer.unref();
			return true;
		} catch {
			return false;
		}
	}
	try {
		// info 负号表示进程组：整组终止（含孙进程）
		process.kill(-pid, 'SIGKILL');
		return true;
	} catch {
		try {
			process.kill(pid, 'SIGKILL');
			return true;
		} catch {
			return false;
		}
	}
}

/**
 * 向进程树发送终止信号（优雅终止优先）。
 * @param pid 进程标识
 */
export function terminateProcessTree(pid: number | undefined): void {
	if (!pid || pid <= 0) {
		return;
	}
	if (process.platform === 'win32') {
		killProcessTree(pid);
		return;
	}
	try {
		process.kill(-pid, 'SIGTERM');
	} catch {
		try {
			process.kill(pid, 'SIGTERM');
		} catch {
			// info 进程已退出：无需终止
		}
	}
}
