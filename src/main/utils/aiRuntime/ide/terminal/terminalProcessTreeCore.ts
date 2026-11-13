/**
 * terminalProcessTreeCore — 分平台进程树终止策略（纯逻辑）。
 *
 * ConPTY 下 pty 退出不保证子进程树全部结束，Windows 收尾升级时必须按进程树强制终止；
 * POSIX 由 pty 信号与进程组语义处理，不构造系统终止命令。
 */

/** 是否启用进程树强杀（仅 Windows 需要） */
export function shouldForceTreeKill(platform: NodeJS.Platform): boolean {
	return platform === 'win32';
}

/**
 * 构造 Windows 进程树终止参数（taskkill /T 终止整棵树，/F 强制结束）。
 * @param pid 目标进程号
 * @returns taskkill 参数数组
 */
export function buildWindowsTreeKillArgs(pid: number): string[] {
	return ['/pid', String(pid), '/T', '/F'];
}

/**
 * 校验进程号可用（仅接受正整数）。
 * @param pid 候选进程号
 * @returns 是否可作为终止目标
 */
export function isValidPid(pid: number | null | undefined): pid is number {
	return typeof pid === 'number' && Number.isInteger(pid) && pid > 0;
}
