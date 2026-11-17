/**
 * SFTP 连接目标解析与跳板/代理隧道装配。
 *
 * 从 SFTP 服务拆出：合并 ssh_config 与 Profile 的连接参数、
 * 生成隧道计划、把隧道子进程 stdio 组合为 SFTP 客户端的传输流。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { Duplex } from 'node:stream';
import { resolveSshHostDirectives } from '../ssh/sshConfigLoaderCore';
import { mergeSshConnectionConfig, sanitizeSshOptionValue } from '../ssh/sshJumpArgsCore';
import { buildSshTunnelPlan, type SshTunnelPlan } from '../ssh/sshTunnelCore';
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
}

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
	// info 隧道 stderr 只排空不汇聚，避免管道背压阻塞握手
	child.stderr?.resume();
	return { child, sock: Duplex.from({ readable: child.stdout, writable: child.stdin }) };
}

/**
 * 结束隧道子进程（异常静默，连接关闭时尽力回收）。
 * @param child 隧道进程
 */
export function stopSshTunnel(child?: ChildProcess | null): void {
	if (!child) {
		return;
	}
	try {
		child.kill();
	} catch {
		/* ignore */
	}
}
