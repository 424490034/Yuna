/**
 * SSH 跳板/代理隧道参数核心。
 *
 * 口径：
 * - 跳板优先于代理命令（与 OpenSSH 的 ProxyJump > ProxyCommand 一致）；
 * - 跳板用系统 ssh 的 `-W` 建立 stdio 隧道，多级跳点交给 `-J`；
 * - 代理命令展开 `%h`/`%p`/`%r`/`%%`，经 shell 解释（命令本身由用户配置）；
 * - 所有参与命令行的目标值先校验，拒绝空白、控制字符与选项样式注入。
 */
/** 无效原因 */
export type SshTunnelInvalidReason = 'invalid-target' | 'invalid-jump' | 'invalid-proxy-command';

/** 隧道计划：无需隧道、可执行命令或无效配置 */
export type SshTunnelPlan =
	| { kind: 'none' }
	| { kind: 'invalid'; reason: SshTunnelInvalidReason }
	| { kind: 'command'; command: string; args: string[]; shell: boolean };

/** 隧道参数入参 */
export interface SshTunnelPlanInput {
	/** 目标主机（已解析 HostName） */
	targetHost: string;
	/** 目标端口 */
	targetPort: number;
	/** 目标用户（ProxyCommand 的 `%r`） */
	targetUser?: string;
	/** 跳板（支持 `user@host` 与逗号分隔多级） */
	jumpHost?: string;
	/** 代理命令 */
	proxyCommand?: string;
	/** 运行平台 */
	platform?: NodeJS.Platform;
}

/** 主机字面量（允许域名、IPv4、IPv6 与方括号） */
const HOST_RE = /^[A-Za-z0-9._:%[\]-]+$/;

/** 用户名字面量 */
const USER_RE = /^[A-Za-z0-9._-]+$/;

/** 跳点字面量（可选 user@ 与 :port） */
const HOP_RE = /^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9._:%[\]-]+(?::\d{1,5})?$/;

/** 是否含控制字符（代理命令允许空格，主机/用户/跳点不允许） */
function hasUnsafeChars(value: string, allowSpace = false): boolean {
	for (const char of value) {
		const code = char.codePointAt(0) ?? 0;
		if (code === 0x20) {
			if (allowSpace) {
				continue;
			}
			return true;
		}
		if (code <= 0x1f || code === 0x7f) {
			return true;
		}
	}
	return false;
}

/** 校验目标主机与用户 */
function isValidTarget(host: string, port: number, user?: string): boolean {
	if (!host || hasUnsafeChars(host) || !HOST_RE.test(host)) {
		return false;
	}
	if (!Number.isInteger(port) || port <= 0 || port > 65535) {
		return false;
	}
	return user === undefined || user === '' || (!hasUnsafeChars(user) && USER_RE.test(user));
}

/** 校验跳点列表 */
function parseJumpHosts(jumpHost: string): string[] | null {
	const hops = jumpHost
		.split(',')
		.map((hop) => hop.trim())
		.filter(Boolean);
	if (hops.length === 0) {
		return null;
	}
	for (const hop of hops) {
		if (hop.startsWith('-') || hasUnsafeChars(hop) || !HOP_RE.test(hop)) {
			return null;
		}
	}
	return hops;
}

/** 展开代理命令占位符 */
function expandProxyCommand(command: string, input: SshTunnelPlanInput): string {
	return command
		.replace(/%[hpr%]/g, (token) => {
			if (token === '%h') return input.targetHost;
			if (token === '%p') return String(input.targetPort);
			if (token === '%r') return input.targetUser ?? '';
			return '%';
		});
}

/**
 * 生成连接隧道计划。
 * @param input 隧道参数
 * @returns 隧道计划
 */
export function buildSshTunnelPlan(input: SshTunnelPlanInput): SshTunnelPlan {
	if (!isValidTarget(input.targetHost, input.targetPort, input.targetUser)) {
		return { kind: 'invalid', reason: 'invalid-target' };
	}
	if (input.proxyCommand !== undefined && input.proxyCommand.trim() === '') {
		return { kind: 'invalid', reason: 'invalid-proxy-command' };
	}
	const jump = input.jumpHost?.trim();
	if (jump) {
		const hops = parseJumpHosts(jump);
		if (!hops) {
			return { kind: 'invalid', reason: 'invalid-jump' };
		}
		const args = ['-W', `${input.targetHost}:${input.targetPort}`, '-o', 'BatchMode=yes'];
		if (hops.length > 1) {
			args.push('-J', hops.slice(0, -1).join(','));
		}
		args.push(hops[hops.length - 1]!);
		return { kind: 'command', command: 'ssh', args, shell: false };
	}
	const proxyCommand = input.proxyCommand?.trim();
	if (proxyCommand) {
		if (hasUnsafeChars(proxyCommand, true)) {
			return { kind: 'invalid', reason: 'invalid-proxy-command' };
		}
		const expanded = expandProxyCommand(proxyCommand, input);
		const windows = (input.platform ?? process.platform) === 'win32';
		return windows
			? { kind: 'command', command: 'cmd', args: ['/c', expanded], shell: false }
			: { kind: 'command', command: '/bin/sh', args: ['-c', expanded], shell: false };
	}
	return { kind: 'none' };
}

