/**
 * portProbe —— 启动前探测目标端口是否已有监听方占用。
 *
 * 预检只判断「能否连上」：连接成功视为已占用，连接被拒、超时或探测自身异常
 * 一律视为未确认占用，避免探测失败阻断合法启动。
 */

import net from 'node:net';

/** 默认探测超时（毫秒） */
const DEFAULT_PROBE_TIMEOUT_MS = 500;

/**
 * 探测端口是否已被占用。
 * @param host 目标主机
 * @param port 目标端口
 * @param timeoutMs 探测超时（毫秒）
 * @returns 连接成功返回 true；连接被拒、超时或探测异常返回 false
 */
export function probePortOccupied(
	host: string,
	port: number,
	timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<boolean> {
	return new Promise<boolean>((resolve) => {
		const socket = net.connect({ host, port });
		let settled = false;
		const finish = (occupied: boolean): void => {
			if (settled) return;
			settled = true;
			socket.destroy();
			resolve(occupied);
		};
		socket.setTimeout(timeoutMs);
		socket.once('connect', () => finish(true));
		socket.once('timeout', () => finish(false));
		socket.once('error', () => finish(false));
	});
}
