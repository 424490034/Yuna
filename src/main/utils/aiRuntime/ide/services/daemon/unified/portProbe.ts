/**
 * portProbe —— 启动前探测目标端口能否被绑定。
 *
 * 通过临时监听目标端口判断可绑定状态：能绑定即端口空闲；绑定返回 EADDRINUSE
 * 说明端口已被占用；EACCES/EPERM 说明无权绑定；其余错误（含探测自身异常/超时）
 * 无法确认，交由启动后的就绪探测继续判定，避免误阻断合法启动。
 */

import net from 'node:net';

/** 绑定探测超时（毫秒）：超时视为无法确认，不阻断启动 */
const DEFAULT_BIND_TIMEOUT_MS = 800;

/** 端口绑定预检结果 */
export type PortBindProbe =
	| { status: 'free' }
	| { status: 'occupied'; code: 'EADDRINUSE'; message: string }
	| { status: 'denied'; code: 'EACCES' | 'EPERM'; message: string }
	| { status: 'unknown'; code: string | undefined; message: string };

/**
 * 归类绑定错误：占用、权限拒绝与其余未知错误。
 * @param error 绑定错误
 * @returns 归类后的预检结果
 */
export function classifyPortBindError(error: NodeJS.ErrnoException): PortBindProbe {
	const code = error.code;
	const message = error.message;
	if (code === 'EADDRINUSE') {
		return { status: 'occupied', code, message };
	}
	if (code === 'EACCES' || code === 'EPERM') {
		return { status: 'denied', code, message };
	}
	return { status: 'unknown', code, message };
}

/**
 * 探测端口能否绑定。
 * @param host 目标主机
 * @param port 目标端口
 * @param timeoutMs 探测超时（毫秒）
 * @returns 预检结果：空闲、占用、权限拒绝或未知
 */
export function probePortBindable(
	host: string,
	port: number,
	timeoutMs = DEFAULT_BIND_TIMEOUT_MS,
): Promise<PortBindProbe> {
	return new Promise<PortBindProbe>((resolve) => {
		const server = net.createServer();
		let settled = false;
		// 超时或探测自身异常时视为无法确认，不判定为占用。
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			server.close(() => undefined);
			resolve({
				status: 'unknown',
				code: 'ETIMEDOUT',
				message: `bind probe timed out after ${timeoutMs}ms`,
			});
		}, timeoutMs);
		timer.unref?.();
		// 绑定失败：按错误码分类后收敛。
		server.once('error', (error: NodeJS.ErrnoException) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve(classifyPortBindError(error));
		});
		// 绑定成功：立即释放探测占用，再判定端口空闲。
		server.listen({ host, port, exclusive: true }, () => {
			if (settled) {
				server.close();
				return;
			}
			settled = true;
			clearTimeout(timer);
			server.close((closeError) => {
				if (!closeError) {
					resolve({ status: 'free' });
					return;
				}
				const code = (closeError as NodeJS.ErrnoException).code;
				resolve({ status: 'unknown', code, message: closeError.message });
			});
		});
	});
}
