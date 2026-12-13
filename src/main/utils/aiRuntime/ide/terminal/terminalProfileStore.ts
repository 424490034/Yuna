/**
 * 终端 Profile 主进程侧注册表。
 *
 * 数据源：渲染层经 term:settingsSync 同步的用户终端设置（syncTerminalSettings 落点）。
 * 消费方：IDE 内置 agent 的 terminal 工具（list_profiles/open/exec 按名称或 id 解析
 * 用户配置的 profile，含 SSH 参数构建与存储密码自动填充）。
 */

import os from 'node:os';

import type { BuiltinTerminalProfileDescriptor } from './terminalBuiltinProfiles';
import { listBuiltinTerminalProfiles } from './terminalBuiltinProfiles';
import { getTerminalProfilePassword, hasTerminalProfilePassword } from './terminalProfileSecrets';
import { resolveSshHostConfig, type SshConfigDirectives } from '../ssh/sshConfigCore';
import { loadSshConfig } from '../ssh/sshConfigLoaderCore';
import { buildSshControlArgs, ensureSshControlDir } from '../ssh/sshControlMasterCore';
import { mergeSshConnectionConfig } from '../ssh/sshJumpArgsCore';

/** 用户/内置 profile 的结构化形状（渲染层 TerminalProfile 同构子集） */
type TerminalProfileRecord = BuiltinTerminalProfileDescriptor;

/** terminal 工具可见的 profile 摘要 */
export type TerminalToolProfileSummary = {
	id: string;
	name: string;
	kind: 'local' | 'ssh';
	source: 'user' | 'builtin';
	target: string;
	authMode?: string;
	hasStoredPassword: boolean;
	defaultProfile: boolean;
	hasRemoteCommand: boolean;
	/** 内置 profile 的别名键（渲染层可映射为 i18n 覆盖名；对应 VS Code overrideName 显示语义） */
	builtinKey?: string;
};

/**
 * picker 排序比较器（1:1 对应 VS Code terminalProfileQuickpick 的
 * _sortProfileQuickPickItems：默认 profile 置顶，其余按名称 localeCompare）。
 */
function compareProfilesForPicker(a: TerminalToolProfileSummary, b: TerminalToolProfileSummary): number {
	if (a.defaultProfile !== b.defaultProfile) {
		return a.defaultProfile ? -1 : 1;
	}
	return a.name.localeCompare(b.name);
}

/** 终端会话创建参数（与 terminalSessionService 一致的结构子集） */
export type TerminalToolCreateOpts = {
	cwd?: string;
	shell?: string;
	args?: string[];
	env?: Record<string, string>;
	cols?: number;
	rows?: number;
	title?: string;
	passwordAutofill?: string;
};

/** SSH 算法默认选项（与渲染层 TERMINAL_SSH_ALGORITHM_OPTIONS 同源） */
const SSH_ALGORITHM_DEFAULTS = {
	cipher: ['chacha20-poly1305@openssh.com', 'aes256-gcm@openssh.com', 'aes256-ctr', 'aes192-ctr', 'aes128-ctr'],
	kex: [
		'mlkem768x25519-sha256',
		'curve25519-sha256',
		'curve25519-sha256@libssh.org',
		'diffie-hellman-group16-sha512',
		'diffie-hellman-group14-sha256',
	],
	hmac: [
		'hmac-sha2-512-etm@openssh.com',
		'hmac-sha2-256-etm@openssh.com',
		'hmac-sha2-512',
		'hmac-sha2-256',
		'hmac-sha1-etm@openssh.com',
		'hmac-sha1',
	],
	serverHostKey: [
		'ssh-ed25519',
		'ecdsa-sha2-nistp256',
		'ecdsa-sha2-nistp521',
		'rsa-sha2-256',
		'rsa-sha2-512',
		'ssh-rsa',
	],
	compression: ['none', 'zlib@openssh.com', 'zlib'],
};

/** 渲染层同步来的用户终端设置缓存（profiles + defaultProfileId） */
let cachedSettings: { profiles: TerminalProfileRecord[]; defaultProfileId: string } | null = null;

/** 渲染进程运行平台（process.platform；未知平台按 linux 处理 shell 枚举） */
function runtimePlatform(): 'win32' | 'darwin' | 'linux' {
	if (process.platform === 'win32' || process.platform === 'darwin' || process.platform === 'linux') {
		return process.platform;
	}
	return 'linux';
}

/** 读取当前缓存（缺失时回退空 profiles） */
function currentSettings(): { profiles: TerminalProfileRecord[]; defaultProfileId: string } {
	if (
		cachedSettings &&
		Array.isArray(cachedSettings.profiles) &&
		typeof cachedSettings.defaultProfileId === 'string'
	) {
		return cachedSettings;
	}
	return { profiles: [], defaultProfileId: '' };
}

/** 判定 profile 是否属于用户自定义集合 */
function profileSource(profile: TerminalProfileRecord, customProfiles: TerminalProfileRecord[]): 'user' | 'builtin' {
	return customProfiles.some((item) => item.id === profile.id) ? 'user' : 'builtin';
}

/** 按 id 或精确名称匹配 profile */
function profileMatchesNeedle(profile: TerminalProfileRecord, needle: string): boolean {
	const trimmed = needle.trim();
	if (!trimmed) {
		return false;
	}
	const lower = trimmed.toLowerCase();
	return profile.id === trimmed || profile.name.trim().toLowerCase() === lower;
}

/** 解析目标 profile：显式 needle 优先，缺省回退默认 profile */
async function resolveStoredProfile(profileNeedle?: string | null): Promise<{
	profile: TerminalProfileRecord;
	source: 'user' | 'builtin';
	defaultProfileId: string;
} | null> {
	const settings = currentSettings();
	const builtins = await listBuiltinTerminalProfiles();
	const customProfiles = settings.profiles ?? [];
	if (profileNeedle?.trim()) {
		const explicit =
			customProfiles.find((profile) => profileMatchesNeedle(profile, profileNeedle)) ??
			builtins.find((profile) => profileMatchesNeedle(profile, profileNeedle)) ??
			null;
		if (!explicit) {
			return null;
		}
		return {
			profile: explicit,
			source: profileSource(explicit, customProfiles),
			defaultProfileId: settings.defaultProfileId ?? '',
		};
	}
	const fallback =
		customProfiles.find((profile) => profile.id === settings.defaultProfileId) ??
		customProfiles[0] ??
		builtins[0] ??
		null;
	if (!fallback) {
		return null;
	}
	return {
		profile: fallback,
		source: profileSource(fallback, customProfiles),
		defaultProfileId: settings.defaultProfileId ?? '',
	};
}

/** 将 args 字符串按 shell 风格切分（支持 "..." / '...' 引号；与渲染层 parseArgsString 同源） */
function parseArgsString(s: string): string[] {
	const trimmed = s.trim();
	if (!trimmed) {
		return [];
	}
	const out: string[] = [];
	const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(trimmed))) {
		out.push(m[1] ?? m[2] ?? m[3] ?? '');
	}
	return out;
}

/** 每行 KEY=VAL；返回 undefined 表示没有自定义项（与渲染层 parseEnvString 同源） */
function parseEnvString(s: string): Record<string, string> | undefined {
	const lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
	if (lines.length === 0) {
		return undefined;
	}
	const env: Record<string, string> = {};
	for (const line of lines) {
		const eq = line.indexOf('=');
		if (eq <= 0) {
			continue;
		}
		const key = line.slice(0, eq).trim();
		if (!key) {
			continue;
		}
		env[key] = line.slice(eq + 1);
	}
	return Object.keys(env).length ? env : undefined;
}

/** 收集 SSH 身份文件列表（新列表字段 + 遗留单文件字段去重合并） */
function collectIdentityFiles(profile: TerminalProfileRecord): string[] {
	const files = Array.isArray(profile.sshIdentityFiles)
		? profile.sshIdentityFiles.filter((item): item is string => typeof item === 'string')
		: [];
	if (typeof profile.sshIdentityFile === 'string' && profile.sshIdentityFile.trim()) {
		files.push(profile.sshIdentityFile);
	}
	return Array.from(new Set(files.map((item) => item.trim()).filter(Boolean)));
}

/** 算法配置与默认一致时不再追加 -o 参数 */
function matchesAlgorithmDefault(items: string[], defaults: string[]): boolean {
	return items.length === defaults.length && items.every((item, index) => item === defaults[index]);
}

/** 追加 SSH 算法参数（与渲染层 appendSshAlgorithmArgs 同源） */
function appendSshAlgorithmArgs(
	args: string[],
	algorithms: TerminalProfileRecord['sshAlgorithms'],
): void {
	if (algorithms.cipher.length && !matchesAlgorithmDefault(algorithms.cipher, SSH_ALGORITHM_DEFAULTS.cipher)) {
		args.push('-o', `Ciphers=${algorithms.cipher.join(',')}`);
	}
	if (algorithms.kex.length && !matchesAlgorithmDefault(algorithms.kex, SSH_ALGORITHM_DEFAULTS.kex)) {
		args.push('-o', `KexAlgorithms=${algorithms.kex.join(',')}`);
	}
	if (algorithms.hmac.length && !matchesAlgorithmDefault(algorithms.hmac, SSH_ALGORITHM_DEFAULTS.hmac)) {
		args.push('-o', `MACs=${algorithms.hmac.join(',')}`);
	}
	if (
		algorithms.serverHostKey.length &&
		!matchesAlgorithmDefault(algorithms.serverHostKey, SSH_ALGORITHM_DEFAULTS.serverHostKey)
	) {
		args.push('-o', `HostKeyAlgorithms=${algorithms.serverHostKey.join(',')}`);
	}
	if (
		algorithms.compression.length &&
		!matchesAlgorithmDefault(algorithms.compression, SSH_ALGORITHM_DEFAULTS.compression)
	) {
		const first = algorithms.compression[0];
		args.push('-o', `Compression=${first === 'none' ? 'no' : 'yes'}`);
	}
}

/** 追加端口转发参数（与渲染层 appendSshForwardingArgs 同源） */
function appendSshForwardingArgs(args: string[], forwards: TerminalProfileRecord['sshForwardedPorts']): void {
	for (const forward of forwards) {
		if (forward.type === 'dynamic' && forward.port > 0) {
			args.push('-D', `${forward.host || '127.0.0.1'}:${forward.port}`);
			continue;
		}
		if (forward.port <= 0 || forward.targetPort <= 0) {
			continue;
		}
		const source = `${forward.host || '127.0.0.1'}:${forward.port}`;
		const target = `${forward.targetAddress || '127.0.0.1'}:${forward.targetPort}`;
		if (forward.type === 'remote') {
			args.push('-R', `${source}:${target}`);
		} else {
			args.push('-L', `${source}:${target}`);
		}
	}
}

/** POSIX 单引号转义（远端命令注入 sh -lc 时使用） */
function quotePosixShellArg(value: string): string {
	return `'${value.replace(/'/g, `'"'"'`)}'`;
}

/** 读取目标主机在用户 ssh_config 中的有效指令（读取失败按空配置处理） */
function resolveSshConfigForHost(host: string): SshConfigDirectives | undefined {
  const target = host.trim();
  if (!target) return undefined;
  try {
    return resolveSshHostConfig(loadSshConfig({ home: os.homedir() }), target);
  } catch {
    return undefined;
  }
}

/**
 * 追加连接复用参数：Unix 默认开启（无配置意图时自建控制通道），
 * 平台不支持、配置禁用、端口转发冲突或路径超限时由核心降级为空参数。
 * @param profile 终端 profile
 * @param config 已解析的 ssh_config 指令
 * @returns 追加参数
 */
function buildSshControlArgsForProfile(
  profile: TerminalProfileRecord,
  config: SshConfigDirectives | undefined,
): string[] {
  const plan = buildSshControlArgs({
    home: os.homedir(),
    config,
    extraArgs: parseArgsString(profile.sshExtraArgs),
    hasPortForwarding: profile.sshForwardedPorts.some((forward) => forward.port > 0),
  });
  if (plan.mode !== 'omp' || !plan.controlDir) return plan.args;
  // info 自建控制目录创建失败时回退到无复用连接，避免 ssh 因路径缺失直接失败
  if (!ensureSshControlDir(plan.controlDir)) return [];
  return plan.args;
}

/** 构建 SSH 连接参数（与渲染层 buildSshConnectionArgs 同源） */
function buildSshConnectionArgs(
	profile: TerminalProfileRecord,
	options: {
		allocateTty: boolean;
		includeForwarding: boolean;
		includeRemoteCommand: boolean;
		portFlag: '-p' | '-P';
		includeControlMaster?: boolean;
		config?: SshConfigDirectives;
	},
): string[] {
	const args: string[] = options.allocateTty ? ['-tt'] : [];
	args.push(...parseArgsString(profile.sshExtraArgs));

	switch (profile.sshAuthMode) {
		case 'password':
			args.push('-o', 'PreferredAuthentications=password');
			break;
		case 'publicKey':
		case 'agent':
			args.push('-o', 'PreferredAuthentications=publickey');
			break;
		case 'keyboardInteractive':
			args.push('-o', 'PreferredAuthentications=keyboard-interactive');
			break;
		default:
			break;
	}

	// info ssh_config 已解析的跳板/代理/用户/端口/身份文件传入执行链路；显式 profile 配置优先
	const effective = mergeSshConnectionConfig({
		config: options.config,
		explicit: {
			proxyCommand: profile.sshProxyCommand,
			proxyJump: profile.sshJumpHost,
			user: profile.sshUser,
			port: profile.sshPort,
			identityFiles: collectIdentityFiles(profile),
		},
	});

	if (effective.proxyCommand) {
		args.push('-o', `ProxyCommand=${effective.proxyCommand}`);
	}
	if (effective.proxyJump) {
		args.push('-J', effective.proxyJump);
	}
	if (profile.sshKeepAliveInterval > 0) {
		args.push('-o', `ServerAliveInterval=${profile.sshKeepAliveInterval}`);
	}
	if (profile.sshKeepAliveInterval > 0 && profile.sshKeepAliveCountMax > 0) {
		args.push('-o', `ServerAliveCountMax=${profile.sshKeepAliveCountMax}`);
	}
	if (profile.sshReadyTimeout > 0 && profile.sshReadyTimeout !== 20_000) {
		args.push('-o', `ConnectTimeout=${Math.max(1, Math.floor(profile.sshReadyTimeout / 1000))}`);
	}
	if (profile.sshSkipBanner) {
		args.push('-q');
	}

	appendSshAlgorithmArgs(args, profile.sshAlgorithms);
	if (options.includeForwarding) {
		appendSshForwardingArgs(args, profile.sshForwardedPorts);
	}
	if (options.includeControlMaster) {
		args.push(...buildSshControlArgsForProfile(profile, options.config));
	}

	for (const identity of effective.identityFiles) {
		args.push('-i', identity);
	}

	if (effective.port && effective.port !== 22) {
		args.push(options.portFlag, String(effective.port));
	}

	const target = [effective.user, profile.sshHost.trim()].filter(Boolean).join('@');
	if (target) {
		args.push(target);
	}

	if (options.includeRemoteCommand) {
		args.push(...parseArgsString(profile.sshRemoteCommand));
	}
	return args;
}

/** 交互式 SSH 参数（-tt + 转发 + 远端命令） */
function buildSshArgs(profile: TerminalProfileRecord): string[] {
	const config = resolveSshConfigForHost(profile.sshHost);
	return buildSshConnectionArgs(profile, {
		allocateTty: true,
		includeForwarding: true,
		includeRemoteCommand: true,
		portFlag: '-p',
		config,
	});
}

/** 一次性 SSH 执行参数（远端命令经 sh -lc 包装） */
function buildSshExecArgs(profile: TerminalProfileRecord, command: string): string[] {
	const config = resolveSshConfigForHost(profile.sshHost);
	const remoteCommand = command.trim();
	if (!remoteCommand) {
		return buildSshConnectionArgs(profile, {
			allocateTty: true,
			includeForwarding: true,
			includeRemoteCommand: false,
			portFlag: '-p',
			includeControlMaster: true,
			config,
		});
	}
	return [
		...buildSshConnectionArgs(profile, {
			allocateTty: true,
			includeForwarding: true,
			includeRemoteCommand: false,
			portFlag: '-p',
			includeControlMaster: true,
			config,
		}),
		`sh -lc ${quotePosixShellArg(remoteCommand)}`,
	];
}

/** profile 展示目标（本地 shell 路径或 user@host:port） */
function buildTerminalProfileTarget(profile: TerminalProfileRecord): string {
	if (profile.kind === 'ssh') {
		const user = profile.sshUser.trim();
		const host = profile.sshHost.trim();
		if (!user && !host) {
			return 'SSH';
		}
		const target = [user, host].filter(Boolean).join('@');
		return profile.sshPort && profile.sshPort !== 22 ? `${target}:${profile.sshPort}` : target;
	}
	return profile.shell.trim();
}

/** 根据配置生成终端会话创建参数（SSH 缺少必填项时退回本地逻辑；与渲染层 buildTermSessionCreatePayload 同源） */
function buildTermSessionCreatePayload(
	profile: TerminalProfileRecord,
): Record<string, unknown> {
	const payload: Record<string, unknown> = {};
	if (profile.name.trim()) {
		payload.title = profile.name.trim();
	}
	payload.profileId = profile.id;
	const env = parseEnvString(profile.env);
	if (env) {
		payload.env = env;
	}
	if (profile.cwd.trim()) {
		payload.cwd = profile.cwd.trim();
	}

	const sshReady =
		profile.kind === 'ssh' && profile.sshHost.trim().length > 0 && profile.sshUser.trim().length > 0;

	if (sshReady) {
		payload.sshAuthMode = profile.sshAuthMode;
		payload.shell = runtimePlatform() === 'win32' ? 'ssh.exe' : 'ssh';
		payload.args = buildSshArgs(profile);
		return payload;
	}

	if (profile.shell.trim()) {
		payload.shell = profile.shell.trim();
	}
	const a = parseArgsString(profile.args);
	if (a.length) {
		payload.args = a;
	}
	return payload;
}

/** 将会话创建载荷映射为 TerminalToolCreateOpts（含 SSH 密码自动填充） */
function toCreateOptsFromPayload(payload: Record<string, unknown>): TerminalToolCreateOpts {
	let args: string[] | undefined;
	if (Array.isArray(payload.args)) {
		const next = payload.args.filter((value): value is string => typeof value === 'string');
		if (next.length > 0) {
			args = next;
		}
	}

	let env: Record<string, string> | undefined;
	if (payload.env && typeof payload.env === 'object') {
		const entries = Object.entries(payload.env as Record<string, unknown>).filter(
			([key, value]) => typeof key === 'string' && typeof value === 'string',
		) as [string, string][];
		if (entries.length > 0) {
			env = Object.fromEntries(entries);
		}
	}

	return {
		cwd: typeof payload.cwd === 'string' && payload.cwd.trim() ? payload.cwd.trim() : undefined,
		shell: typeof payload.shell === 'string' && payload.shell.trim() ? payload.shell.trim() : undefined,
		args,
		env,
		title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : undefined,
		passwordAutofill:
			typeof payload.profileId === 'string' &&
			(typeof payload.sshAuthMode !== 'string' ||
				payload.sshAuthMode === 'auto' ||
				payload.sshAuthMode === 'password')
				? getTerminalProfilePassword(payload.profileId) || undefined
				: undefined,
	};
}

/** 汇总 profile 摘要 */
function toSummary(
	profile: TerminalProfileRecord,
	source: 'user' | 'builtin',
	defaultProfileId: string,
): TerminalToolProfileSummary {
	return {
		id: profile.id,
		name: profile.name.trim() || profile.id,
		kind: profile.kind,
		source,
		target: buildTerminalProfileTarget(profile),
		authMode: profile.kind === 'ssh' ? profile.sshAuthMode : undefined,
		hasStoredPassword: hasTerminalProfilePassword(profile.id),
		defaultProfile: profile.id === defaultProfileId,
		hasRemoteCommand: profile.kind === 'ssh' && profile.sshRemoteCommand.trim().length > 0,
		builtinKey: profile.builtinKey,
	};
}

/** 渲染层设置同步落点（term:settingsSync 调用） */
export function syncTerminalSettings(raw: unknown): { profileCount: number } {
	const obj = raw as { profiles?: unknown } | null | undefined;
	if (
		obj &&
		typeof obj === 'object' &&
		Array.isArray(obj.profiles) &&
		typeof (obj as { defaultProfileId?: unknown }).defaultProfileId === 'string'
	) {
		cachedSettings = {
			profiles: obj.profiles as TerminalProfileRecord[],
			defaultProfileId: (obj as { defaultProfileId: string }).defaultProfileId,
		};
		return { profileCount: cachedSettings.profiles.length };
	}
	cachedSettings = null;
	return { profileCount: 0 };
}

/**
 * 按名称/id/host 解析 profile 并映射为 SFTP 连接快照（找不到或非 ssh 返回 null）。
 * 供 internal-URL 的 ssh:// handler 复用（与终端面板 SFTP 同源 profile 体系）。
 * @param needle 名称/id/host 片段；缺省取默认 profile
 * @returns SFTP profile 快照；未命中 null
 */
export async function resolveSftpProfileSnapshot(
	needle?: string | null,
): Promise<import('./terminalSftpService').TerminalSftpProfileSnapshot | null> {
	const resolved = await resolveStoredProfile(needle);
	if (!resolved || resolved.profile.kind !== 'ssh') return null;
	const p = resolved.profile;
	return {
		id: p.id,
		name: p.name,
		kind: p.kind,
		sshHost: p.sshHost,
		sshPort: p.sshPort,
		sshUser: p.sshUser,
		sshIdentityFile: p.sshIdentityFile,
		sshIdentityFiles: p.sshIdentityFiles,
		sshAuthMode: p.sshAuthMode,
		sshProxyCommand: p.sshProxyCommand,
		sshJumpHost: p.sshJumpHost,
		sshReadyTimeout: p.sshReadyTimeout,
		sshKeepAliveInterval: p.sshKeepAliveInterval,
		sshKeepAliveCountMax: p.sshKeepAliveCountMax,
	};
}

/** 枚举 terminal 工具可见的全部 profile（用户自定义 + 平台内置去重合并，picker 语义排序） */
export async function listTerminalToolProfiles(): Promise<TerminalToolProfileSummary[]> {
	const settings = currentSettings();
	const customProfiles = settings.profiles ?? [];
	const builtins = await listBuiltinTerminalProfiles();
	const merged: TerminalProfileRecord[] = [...customProfiles];
	for (const builtin of builtins) {
		if (!merged.some((profile) => profile.id === builtin.id)) {
			merged.push(builtin);
		}
	}
	return merged
		.map((profile) => toSummary(profile, profileSource(profile, customProfiles), settings.defaultProfileId))
		// 对应 VS Code picker 数据模型：默认 profile 置顶，其余按名称排序
		.sort(compareProfilesForPicker);
}

/** 按名称/id 解析 profile 并生成会话创建参数（找不到返回 null） */
export async function resolveTerminalToolCreateOpts(profileNeedle?: string | null): Promise<{
	createOpts: TerminalToolCreateOpts;
	profile: TerminalToolProfileSummary;
} | null> {
	const resolved = await resolveStoredProfile(profileNeedle);
	if (!resolved) {
		return null;
	}
	const payload = buildTermSessionCreatePayload(resolved.profile);
	return {
		createOpts: toCreateOptsFromPayload(payload),
		profile: toSummary(resolved.profile, resolved.source, resolved.defaultProfileId),
	};
}

/** 解析一次性 SSH 执行参数（仅支持 SSH profile 且无预置远端命令） */
export async function resolveTerminalToolExecCreateOpts(
	profileNeedle: string | null | undefined,
	command: string,
): Promise<
	| { createOpts: TerminalToolCreateOpts; profile: TerminalToolProfileSummary }
	| { error: string }
	| null
> {
	const resolved = await resolveStoredProfile(profileNeedle);
	if (!resolved) {
		return null;
	}
	const summary = toSummary(resolved.profile, resolved.source, resolved.defaultProfileId);
	if (resolved.profile.kind !== 'ssh') {
		return {
			error:
				'Terminal exec only supports SSH profiles. Use run for local shells, or open + write/read for a persistent interactive session.',
		};
	}
	if (summary.hasRemoteCommand) {
		return {
			error:
				"Terminal exec does not support SSH profiles with a preset remote command. Clear the profile's remote command or use open + write/read.",
		};
	}
	const payload = buildTermSessionCreatePayload(resolved.profile);
	return {
		createOpts: {
			...toCreateOptsFromPayload(payload),
			shell: runtimePlatform() === 'win32' ? 'ssh.exe' : 'ssh',
			args: buildSshExecArgs(resolved.profile, command),
		},
		profile: summary,
	};
}
