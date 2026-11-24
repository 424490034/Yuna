/**
 * SFTP 连接目标解析与跳板/代理隧道装配。
 *
 * 从 SFTP 服务拆出：合并 ssh_config 与 Profile 的连接参数、
 * 生成隧道计划、把隧道子进程 stdio 组合为 SFTP 客户端的传输流。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { Duplex, Writable } from 'node:stream';
import { resolveSshHostDirectives } from '../ssh/sshConfigLoaderCore';
import { mergeSshConnectionConfig, sanitizeSshOptionValue } from '../ssh/sshJumpArgsCore';
import { buildSshTunnelPlan, type SshTunnelPlan } from '../ssh/sshTunnelCore';
import { createTunnelSendQueue, type TunnelSendQueue, type TunnelWriteSink } from '../ssh/tunnelSendQueue';
import type { TerminalSftpProfileSnapshot } from './terminalSftpService';

/** 合并 ssh_config 与 Profile 后的有效连接目标 */
export interface SftpEffectiveTarget {
	host: string;
	port: number;
	user: string;
	proxyCommand?: string;
	proxyJump?: string;
}

/** 隧道进程与 stdio 双工流 */
export interface SshTunnelProcess {
	child: ChildProcess;
	sock: Duplex;
	/** 隧道发送端有界背压队列 */
	sender: TunnelSendQueue;
}

/** 隧道排队字节上限（防大文件上传时内存无界增长） */
const TUNNEL_MAX_QUEUED_BYTES = 1024 * 1024;

/** 隧道单帧分片上限（避免单次大写入长时间阻塞控制流） */
const TUNNEL_MAX_FRAME_BYTES = 64 * 1024;

/** 收集 Profile 身份文件列表（新旧字段去重） */
export function collectProfileIdentityFiles(profile: TerminalSftpProfileSnapshot): string[] {
	const files = [
		...(Array.isArray(profile.sshIdentityFiles) ? profile.sshIdentityFiles : []),
		profile.sshIdentityFile || '',
	]
		.map((item) => String(item || '').trim())
		.filter(Boolean);
	return Array.from(new Set(files));
}

/**
 * 解析有效连接目标：Profile 显式配置优先，缺项由 ssh_config 补齐。
 * @param profile SFTP Profile 快照
 * @returns 有效目标
 */
export function resolveEffectiveSftpTarget(profile: TerminalSftpProfileSnapshot): SftpEffectiveTarget {
	const config = resolveSshHostDirectives(profile.sshHost);
	const effective = mergeSshConnectionConfig({
		config,
		explicit: {
			proxyCommand: profile.sshProxyCommand,
			proxyJump: profile.sshJumpHost,
			user: profile.sshUser,
			port: profile.sshPort,
			identityFiles: collectProfileIdentityFiles(profile),
		},
	});
	const host = sanitizeSshOptionValue(config?.hostName) ?? profile.sshHost.trim();
	const port = effective.port && effective.port > 0 ? effective.port : profile.sshPort > 0 ? profile.sshPort : 22;
	return {
		host,
		port,
		user: effective.user ?? profile.sshUser.trim(),
		proxyCommand: effective.proxyCommand,
		proxyJump: effective.proxyJump,
	};
}

/**
 * 生成连接隧道计划。
 * @param target 有效目标
 * @returns 隧道计划
 */
export function planSftpTunnel(target: SftpEffectiveTarget): SshTunnelPlan {
	return buildSshTunnelPlan({
		targetHost: target.host,
		targetPort: target.port,
		targetUser: target.user,
		jumpHost: target.proxyJump,
		proxyCommand: target.proxyCommand,
	});
}

/**
 * 启动跳板/代理隧道，把子进程 stdio 组合为 SFTP 客户端的传输流。
 * @param plan 可执行隧道计划
 * @returns 隧道进程；stdio 不可用时返回 null
 */
export function spawnSshTunnel(plan: Extract<SshTunnelPlan, { kind: 'command' }>): SshTunnelProcess | null {
	const child = spawn(plan.command, plan.args, {
		stdio: ['pipe', 'pipe', 'pipe'],
		windowsHide: true,
		shell: plan.shell,
	});
	if (!child.stdin || !child.stdout) {
		stopSshTunnel(child);
		return null;
	}
	const stdin = child.stdin;
	const stdout = child.stdout;
	// info 子进程 stdin 走有界背压队列：写入超过上限时暂停 SFTP 客户端写入，而非堆内存
	const sender = createTunnelSendQueue({
		sink: createChildStdinSink(stdin),
		maxQueuedBytes: TUNNEL_MAX_QUEUED_BYTES,
		maxFrameBytes: TUNNEL_MAX_FRAME_BYTES,
	});
	const writable = new Writable({
		highWaterMark: TUNNEL_MAX_FRAME_BYTES,
		write(chunk: Buffer | string, encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
			const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
			void pumpTunnelChunk(sender, buffer, callback);
		},
		final(callback: (error?: Error | null) => void): void {
			sender.close();
			callback();
		},
		destroy(error: Error | null, callback: (error?: Error | null) => void): void {
			sender.cancel(error ?? new Error('SSH 隧道已关闭'));
			callback(error);
		},
	});
	const sock = Duplex.from({ readable: stdout, writable });
	// info 子进程异常/退出时释放等待者，避免写侧永久挂起
	const cancelSender = (error: Error): void => sender.cancel(error);
	child.on('error', (error) => cancelSender(error instanceof Error ? error : new Error(String(error))));
	child.once('close', () => cancelSender(new Error('SSH 隧道子进程已退出')));
	stdin.on('error', (error) => cancelSender(error instanceof Error ? error : new Error(String(error))));
	// info 隧道 stderr 只排空不汇聚，避免管道背压阻塞握手
	child.stderr?.resume();
	return { child, sock, sender };
}

/**
 * 结束后端隧道（支持隧道对象或裸子进程；异常静默）。
 * @param target 隧道进程或子进程
 */
export function stopSshTunnel(target?: SshTunnelProcess | ChildProcess | null): void {
	if (!target) {
		return;
	}
	if (isSshTunnelProcess(target)) {
		// info 优雅关闭发送队列：释放等待者并尽力排空剩余帧
		target.sender.close();
		killChild(target.child);
		return;
	}
	killChild(target);
}

/** 结束子进程（异常静默） */
function killChild(child: ChildProcess): void {
	try {
		child.kill();
	} catch {
		/* ignore */
	}
}

/** 判定是否为完整隧道对象 */
function isSshTunnelProcess(target: SshTunnelProcess | ChildProcess): target is SshTunnelProcess {
	return 'child' in target && 'sender' in target;
}

/** 把子进程 stdin 适配为背压队列的底层可写汇 */
function createChildStdinSink(stdin: Writable): TunnelWriteSink {
	return {
		write: (chunk) => stdin.write(chunk),
		onDrain: (listener) => {
			stdin.once('drain', listener);
			return () => {
				stdin.off('drain', listener);
			};
		},
		get destroyed(): boolean {
			return stdin.destroyed;
		},
	};
}

/**
 * 把一片 SFTP 写入排入有界队列；队列满时等待排空后重试，保证不丢数据。
 * @param sender 隧道发送队列
 * @param chunk 写入分片
 * @param callback Writable 回写回调
 */
async function pumpTunnelChunk(
	sender: TunnelSendQueue,
	chunk: Buffer,
	callback: (error?: Error | null) => void,
): Promise<void> {
	for (;;) {
		if (sender.closed) {
			callback(new Error('SSH 隧道已关闭'));
			return;
		}
		if (sender.send('data', chunk)) {
			callback();
			return;
		}
		try {
			await sender.drained();
		} catch (error) {
			callback(error instanceof Error ? error : new Error(String(error)));
			return;
		}
	}
}
