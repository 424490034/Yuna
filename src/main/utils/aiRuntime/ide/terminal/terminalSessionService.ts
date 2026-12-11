/**
 * 全能终端：按窗口归属隔离的 pty 会话池（纯服务层）。
 *
 * - 会话归属创建来源：窗口会话（origin='window'）仅归属窗口可见可操作；
 *   agent 会话（origin='agent'）任意窗口可见（全能终端窗口可监视/关闭）
 * - 维护每会话的环形输出缓冲（供窗口晚开、agent 读取使用）
 * - 广播 `term:data` / `term:exit` / `term:listChanged` 到所有已订阅的 webContents
 */

import { BrowserWindow, type WebContents } from 'electron';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import * as os from 'node:os';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as pty from '@lydell/node-pty';
import { readdirSync } from 'node:fs';
import { getBinaryEnv, getMiseShimsDir } from '../../../binary/binaryEnv';
import { aiLogger } from '../../../logger';
import { getShellIntegrationInjection } from './shellIntegrationInjection';
import { appendTerminalAuthPromptTail, detectTerminalAuthPrompt, type TerminalSessionAuthPromptKind } from './terminalAuthPrompt';
import {
	filterTerminalSessionsForWindow,
	type TerminalSessionOrigin,
	type TerminalSessionScopeView,
} from './terminalSessionScopeCore';
import { selectOrphanTerminalSessionIds } from './terminalSessionReapCore';
import { selectIdleTerminalSessionIds } from './terminalIdleReapCore';
import { buildNonInteractiveEnv } from './nonInteractiveEnvCore';
import {
	createTerminalLifecycle,
	planTerminalTeardown,
	reduceTerminalLifecycle,
	type TerminalSessionLifecycle,
	type TerminalSessionPhase,
} from './terminalSessionLifecycleCore';
import { buildWindowsTreeKillArgs, isValidPid, shouldForceTreeKill } from './terminalProcessTreeCore';

// 是否为 Windows 平台（进程启动后不会变化，模块加载时求值一次）
const IS_WINDOWS = os.platform() === 'win32';

// 输出环形缓冲上限（字节）
const MAX_BUFFER_BYTES = 256 * 1024;
// 密码自动填充最大尝试次数
const MAX_PASSWORD_AUTOFILL_ATTEMPTS = 1;
// 单次广播的数据块字符上限，超过立即刷出
const MAX_BROADCAST_CHUNK_CHARS = 64 * 1024;

// 终端会话创建参数
export type TerminalSessionCreateOpts = {
	cwd?: string;
	shell?: string;
	args?: string[];
	env?: Record<string, string>;
	cols?: number;
	rows?: number;
	title?: string;
	passwordAutofill?: string;
	/** mise 终端标记：注入 mise shims PATH 与 MISE_* 隔离环境，支持直接调用 CodeCli 安装的编码工具 */
	mise?: boolean;
	/** shell integration：渲染层生成的 nonce（存在即注入 OSC 633 脚本与环境变量） */
	shellIntegration?: { enabled: boolean; nonce: string };
	/** 会话来源：window=窗口 UI 创建（缺省）；agent=agent 工具创建 */
	origin?: TerminalSessionOrigin;
	/** 归属窗口 id（创建窗口或 agent 派发窗口；未知为 null） */
	ownerWinId?: string | null;
};

// 终端会话对外信息
export type TerminalSessionInfo = {
	id: string;
	title: string;
	cwd: string;
	shell: string;
	cols: number;
	rows: number;
	alive: boolean;
	bufferBytes: number;
	createdAt: number;
	/** 终端进程号 */
	pid: number;
	/** 会话来源：window=窗口 UI 创建；agent=agent 工具创建 */
	origin: TerminalSessionOrigin;
	/** 归属窗口 id（窗口会话为创建窗口；agent 会话为派发窗口；未知为 null） */
	ownerWinId: string | null;
	/** 生命周期阶段：closing/exited 会话仍保留尾缓冲供读取，但不应视为可操作存活会话 */
	phase: TerminalSessionPhase;
};

// 终端认证提示事件
export type TerminalSessionAuthPrompt = {
	prompt: string;
	kind: TerminalSessionAuthPromptKind;
	seq: number;
};

// 服务端观察者（主进程侧订阅会话输出增量；渲染层订阅走 WebContents 通道）
export type TerminalSessionObserver = (chunk: string) => void;

// 内部会话实体
type Session = {
	id: string;
	pty: pty.IPty;
	title: string;
	cwd: string;
	shell: string;
	cols: number;
	rows: number;
	alive: boolean;
	createdAt: number;
	buffer: string;
	seq: number;
	subscribers: Set<WebContents>;
	/** 服务端观察者集合（主进程侧按需订阅输出增量） */
	observers: Set<TerminalSessionObserver>;
	exitCode: number | null;
	passwordAutofill: string | null;
	passwordAutofillCount: number;
	recentOutputTail: string;
	pendingAuthPrompt: TerminalSessionAuthPrompt | null;
	pendingBroadcastChunks: string[];
	pendingBroadcastChars: number;
	broadcastScheduled: boolean;
	/** 会话来源：window=窗口 UI 创建；agent=agent 工具创建 */
	origin: TerminalSessionOrigin;
	/** 归属窗口 id（窗口会话为创建窗口；agent 会话为派发窗口；未知为 null） */
	ownerWinId: string | null;
	/** 生命周期状态机（收尾等待与输出接管判定源） */
	lifecycle: TerminalSessionLifecycle;
	/** 一次性命令会话：退出后进入 detached 输出保留窗口 */
	detachedOnExit: boolean;
	/** 最近活动时间（epoch 毫秒；输出/写入/订阅变化时刷新；空闲回收判定源） */
	lastActivity: number;
	/** 收尾定时器（强杀升级 / 延迟释放与硬截止） */
	teardownTimers: {
		escalation: NodeJS.Timeout | null;
		dispose: NodeJS.Timeout | null;
	};
};

// 全部活跃会话表
const sessions = new Map<string, Session>();

/** 空闲回收周期扫描定时器（会话表为空时停摆，首会话创建时重启） */
let idleReapTimer: NodeJS.Timeout | null = null;

// 向 webContents 安全发送消息，销毁或异常时静默忽略
function safeSend(contents: WebContents, channel: string, ...args: unknown[]): void {
	if (!contents.isDestroyed()) {
		try {
			contents.send(channel, ...args);
		} catch {
			/* ignore */
		}
	}
}

// 向会话订阅者广播消息，自动清理已销毁的订阅者
function broadcastToSubscribers(s: Session, channel: string, ...args: unknown[]): void {
	for (const c of [...s.subscribers]) {
		if (c.isDestroyed()) {
			s.subscribers.delete(c);
			continue;
		}
		safeSend(c, channel, ...args);
	}
}

// 向所有窗口广播会话列表变化
function broadcastListChanged(): void {
	for (const win of BrowserWindow.getAllWindows()) {
		if (!win.isDestroyed()) {
			safeSend(win.webContents, 'term:listChanged');
		}
	}
}

// 追加输出块到环形缓冲，超限时仅保留末尾内容
function appendBuffer(s: Session, chunk: string): void {
	const merged = s.buffer + chunk;
	if (merged.length <= MAX_BUFFER_BYTES) {
		s.buffer = merged;
	} else {
		s.buffer = merged.slice(merged.length - MAX_BUFFER_BYTES);
	}
}

// 立即刷出待广播的数据块
function flushPendingBroadcast(s: Session): void {
	s.broadcastScheduled = false;
	if (s.pendingBroadcastChars === 0) {
		return;
	}
	const data = s.pendingBroadcastChunks.join('');
	s.pendingBroadcastChunks = [];
	s.pendingBroadcastChars = 0;
	broadcastToSubscribers(s, 'term:data', s.id, data, s.seq);
}

// 清理会话的全部收尾定时器
function clearSessionTimers(s: Session): void {
	if (s.teardownTimers.escalation) {
		clearTimeout(s.teardownTimers.escalation);
		s.teardownTimers.escalation = null;
	}
	if (s.teardownTimers.dispose) {
		clearTimeout(s.teardownTimers.dispose);
		s.teardownTimers.dispose = null;
	}
}

// 创建不阻止进程退出的定时器（收尾是后台行为）
function scheduleUnrefTimer(callback: () => void, delayMs: number): NodeJS.Timeout {
	const timer = setTimeout(callback, delayMs);
	timer.unref?.();
	return timer;
}

// 删除会话表项：先冲刷待广播输出，再释放 pty 与广播列表变化
function disposeSession(s: Session): void {
	if (s.lifecycle.phase === 'disposed') {
		return;
	}
	clearSessionTimers(s);
	flushPendingBroadcast(s);
	s.lifecycle = reduceTerminalLifecycle(s.lifecycle, { type: 'dispose' });
	try {
		s.pty.kill();
	} catch {
		/* 进程可能已退出，幂等忽略 */
	}
	sessions.delete(s.id);
	broadcastListChanged();
}

// 延迟释放会话：退出后先保留输出窗口，到期再删表
function scheduleSessionDispose(s: Session, delayMs: number): void {
	if (s.teardownTimers.dispose) {
		clearTimeout(s.teardownTimers.dispose);
	}
	s.teardownTimers.dispose = scheduleUnrefTimer(() => {
		s.teardownTimers.dispose = null;
		disposeSession(s);
	}, delayMs);
}

// 按进程树强杀（Windows ConPTY 子进程可能存活于 shell 退出之后）
function forceKillSessionTree(s: Session): void {
	const pid = s.pty.pid;
	if (!shouldForceTreeKill(os.platform()) || !isValidPid(pid)) {
		return;
	}
	try {
		const child = spawn('taskkill.exe', buildWindowsTreeKillArgs(pid), {
			windowsHide: true,
			stdio: 'ignore',
		});
		child.on('error', () => undefined);
		child.unref();
	} catch {
		/* 强杀失败由硬截止兜底 */
	}
}

// 排队广播数据块：攒批合并，超过上限立即刷出，否则等下一个 setImmediate
function queueDataBroadcast(s: Session, chunk: string): void {
	s.pendingBroadcastChunks.push(chunk);
	s.pendingBroadcastChars += chunk.length;
	if (s.pendingBroadcastChars >= MAX_BROADCAST_CHUNK_CHARS) {
		flushPendingBroadcast(s);
		return;
	}
	if (s.broadcastScheduled) {
		return;
	}
	s.broadcastScheduled = true;
	setImmediate(() => flushPendingBroadcast(s));
}

// 构建 PowerShell 交互式启动参数（强制 UTF-8 编码）；头部 5 个基线参数 + 编码初始化串
function powerShellInteractiveArgs(): string[] {
	return [
		'-NoLogo',
		'-NoExit',
		'-NoProfile',
		'-ExecutionPolicy',
		'Bypass',
		'-Command',
		'[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); [Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
	];
}

// 判断给定 shell 是否为 PowerShell
function isPowerShellShell(shell: string): boolean {
	return /(?:^|[\\/])(pwsh|powershell)(?:\.exe)?$/i.test(shell) || /^(pwsh|powershell)(?:\.exe)?$/i.test(shell);
}

// 解析最终使用的 shell 与启动参数（未指定时按平台选择默认 shell）
function resolveShell(requested?: string): { shell: string; args: string[] } {
	const win = IS_WINDOWS;
	if (requested && requested.trim()) {
		const trimmed = requested.trim();
		return {
			shell: trimmed,
			args: win ? (isPowerShellShell(trimmed) ? powerShellInteractiveArgs() : ['/k', 'chcp 65001>nul']) : ['-i'],
		};
	}
	const shell = win ? findPowerShellSync() || process.env.ComSpec || 'cmd.exe' : process.env.SHELL || '/bin/bash';
	const args = win ? (isPowerShellShell(shell) ? powerShellInteractiveArgs() : ['/k', 'chcp 65001>nul']) : ['-i'];
	return { shell, args };
}

// 同步探测系统可用的 PowerShell，返回可执行名或绝对路径；两者皆不可用时返回 null
function findPowerShellSync(): string | null {
	try {
		if (execFileSyncPowerShellProbe('pwsh.exe')) {
			return 'pwsh.exe';
		}
		if (execFileSyncPowerShellProbe('powershell.exe')) {
			return 'powershell.exe';
		}
	} catch {
		// 探测异常继续走绝对路径兜底
	}
	// info PATH 异常/进程冷启动导致 spawn 探测失败的兜底：Windows PowerShell v5.1 系统内置、
	// pwsh 7 为常见安装位置；命中避免回落 cmd.exe（无 ls 等常用命令，用户侧表现为"命令不识别"）
	for (const candidate of WINDOWS_POWERSHELL_FALLBACK_PATHS) {
		try {
			if (existsSync(candidate)) {
				return candidate;
			}
		} catch {
			// 单个候选路径异常不影响其余候选
		}
	}
	return null;
}

// info Windows PowerShell 绝对路径兜底候选（pwsh 7 常见安装位 + 系统内置 v5.1）
const WINDOWS_POWERSHELL_FALLBACK_PATHS = [
	'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
	'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
];

// 以执行 `-Version` 的方式探测 PowerShell 是否可用
function execFileSyncPowerShellProbe(command: string): boolean {
	try {
		execFileSync(command, ['-Version'], { timeout: 1000, stdio: 'ignore', windowsHide: true });
		return true;
	} catch {
		return false;
	}
}

// 扫描 mise shims 目录，返回已安装的编码工具名列表（去重排序，最多 12 个）
function listMiseInstalledTools(): string[] {
	try {
		const dir = getMiseShimsDir();
		if (!existsSync(dir)) {
			return [];
		}
		const known = new Set(['node', 'npm', 'npx', 'mise', 'node-gyp', 'corepack', 'nodevars', 'install_tools']);
		const tools = readdirSync(dir)
			.map((f) => (IS_WINDOWS ? f.replace(/\.(exe|cmd|ps1)$/i, '') : f))
			.filter((f) => f && !f.startsWith('.') && !known.has(f));
		return Array.from(new Set(tools)).sort().slice(0, 12);
	} catch {
		return [];
	}
}

// 向 mise 终端写入欢迎横幅：延迟等 shell 就绪后输出已安装工具提示（兼容 cmd/PowerShell/bash）
function writeMiseBanner(proc: pty.IPty, shell: string): void {
	const isPs = isPowerShellShell(shell);
	const tools = listMiseInstalledTools();
	const toolHint = tools.length ? tools.join('  ') : '(none - install via CodeCli panel)';
	const lines = [
		'[mise terminal] PATH += ~/.yuan-platform/bin/mise/shims',
		`[mise terminal] tools: ${toolHint}`,
	];
	for (const [i, line] of lines.entries()) {
		// cmd/PowerShell 均可执行 echo；引号仅在 PowerShell 下保留，cmd 下去除不影响内容
		const cmd = isPs ? `Write-Host "${line}"` : `echo ${line}`;
		setTimeout(() => {
			try {
				proc.write(`${cmd}\r`);
			} catch {
				// 会话已退出时忽略写入失败
			}
		}, 600 + i * 200);
	}
}

// 创建终端会话并注册输出/退出处理
export function createTerminalSession(opts: TerminalSessionCreateOpts = {}): TerminalSessionInfo {
	const cwd = opts.cwd && existsSync(opts.cwd) ? opts.cwd : process.cwd();
	const { shell, args } = resolveShell(opts.shell);
	const cols = Math.max(2, Math.floor(opts.cols ?? 120));
	const rows = Math.max(1, Math.floor(opts.rows ?? 30));
	const id = randomUUID();
	// 会话来源：窗口交互终端保持用户环境，agent 终端注入非交互环境
	const origin = opts.origin ?? 'window';
	// mise 终端：在用户传入 env 基础上再合并 mise 隔离环境（shims PATH 前置 + MISE_* 变量）
	const baseEnv = opts.mise ? getBinaryEnv() : undefined;
	let mergedEnv = process.env as { [key: string]: string };
	if (opts.env || baseEnv) {
		mergedEnv = {
			...(process.env as Record<string, string>),
			...(baseEnv ?? {}),
			...(opts.env ?? {}),
		} as { [key: string]: string };
		// info Windows 下 process.env 的键为 Path，node-pty 按原键名传给子进程；
		// info 覆盖 PATH 值时必须同步改写原键名，否则出现双键且 Path 优先生效导致注入失效
		const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH');
		if (pathKey && pathKey !== 'PATH' && mergedEnv.PATH != null) {
			mergedEnv[pathKey] = mergedEnv.PATH;
			delete mergedEnv.PATH;
		}
	}
	// info agent 会话注入非交互环境：pager/编辑器/GCM 等交互界面不会挂起命令；
	// info 显式传入的 env 优先于默认值（窗口交互终端保持用户环境不变）
	if (origin === 'agent') {
		mergedEnv = buildNonInteractiveEnv({
			baseEnv: mergedEnv,
			overrides: opts.env,
			platform: os.platform(),
		});
	}
	// info shell integration：显式请求注入时按 shell 生效性计算（支持的 shell 才改参数与环境）
	let spawnArgs = opts.args ?? args;
	if (opts.shellIntegration?.enabled && opts.shellIntegration.nonce) {
		// info pwsh 会话须保留 UTF-8 编码初始化（默认参数表第 7 项即 -Command 串）：
		// 注入模板的 {1} 槽位承接，且注入模块会回补 -NoLogo -NoProfile -ExecutionPolicy Bypass 基线
		const utf8Command = isPowerShellShell(shell) && (!opts.args || opts.args.length === 0) ? powerShellInteractiveArgs()[6] : undefined;
		const injection = getShellIntegrationInjection(
			{
				executable: shell,
				originalArgs: opts.args ?? undefined,
				nonce: opts.shellIntegration.nonce,
				pwshUtf8Command: utf8Command,
				// info zsh：用户原配置目录取会话环境（脚本据此在专用 ZDOTDIR 内回收用户自身配置）；
				// info 来源为合并后的会话环境（含继承环境与调用方注入项），与「取完整 pty 环境」口径一致
				envZdotdir: mergedEnv.ZDOTDIR,
			},
			{ enabled: true },
		);
		if (injection.type === 'injection') {
			spawnArgs = injection.newArgs;
			mergedEnv = { ...mergedEnv, ...injection.envMixin };
			// info zsh：把激活脚本复制进 ZDOTDIR（filesToCopy 1:1；先确保目录存在，缺目录时同样建目录后复制）
			for (const file of injection.filesToCopy ?? []) {
				try {
					mkdirSync(dirname(file.dest), { recursive: true });
					copyFileSync(file.source, file.dest);
				} catch (err) {
					// info 复制失败即撤销 ZDOTDIR 隔离：zsh 一旦设了 ZDOTDIR 便不再回落 $HOME，
					// info 停留在空配置目录会让用户原有 zsh 配置整体失效（历史文件亦分叉），
					// info 故宁可放弃富检测（前端回落启发式）也不破坏用户配置
					delete mergedEnv.ZDOTDIR;
					delete mergedEnv.USER_ZDOTDIR;
					aiLogger.warn('[terminal] shell integration 脚本复制失败，已撤销 ZDOTDIR 隔离', file.source, file.dest, err);
					break;
				}
			}
		} else {
			// info failure 原因落盘（FailedToFindShellIntegrationScript = 打包脚本资源残缺，是静默黑屏的头号取证点）
			aiLogger.warn('[terminal] shell integration 注入回落启发式', injection.reason, shell);
		}
	}
	const proc = pty.spawn(shell, spawnArgs, {
		name: 'xterm-256color',
		cwd,
		env: mergedEnv,
		cols,
		rows,
	});
	// mise 终端欢迎横幅：延迟写入 echo 命令（等 shell 就绪），展示已安装的编码工具
	if (opts.mise) {
		writeMiseBanner(proc, shell);
	}
	const session: Session = {
		id,
		pty: proc,
		title: opts.title?.trim() || defaultTitleForShell(shell),
		cwd,
		shell,
		cols,
		rows,
		alive: true,
		createdAt: Date.now(),
		buffer: '',
		seq: 0,
		subscribers: new Set(),
		observers: new Set(),
		exitCode: null,
		passwordAutofill: opts.passwordAutofill || null,
		passwordAutofillCount: 0,
		recentOutputTail: '',
		pendingAuthPrompt: null,
		pendingBroadcastChunks: [],
		pendingBroadcastChars: 0,
		broadcastScheduled: false,
		origin,
		ownerWinId: opts.ownerWinId ?? null,
		lifecycle: createTerminalLifecycle(),
		detachedOnExit: false,
		lastActivity: Date.now(),
		teardownTimers: { escalation: null, dispose: null },
	};
	sessions.set(id, session);
	// info 首会话/新会话即确保空闲回收扫描在跑
	scheduleIdleReapTimer();
	proc.onData((data) => {
		session.seq += 1;
		session.lastActivity = Date.now();
		appendBuffer(session, data);
		const authPrompt = maybeHandleAuthPrompt(session, data);
		queueDataBroadcast(session, data);
		// info 服务端观察者分发（主进程侧按需订阅输出增量）
		for (const observer of [...session.observers]) {
			try {
				observer(data);
			} catch {
				/* 单个观察者异常不影响其他订阅者 */
			}
		}
		if (authPrompt) {
			broadcastToSubscribers(session, 'term:authPrompt', id, authPrompt);
		}
	});
	proc.onExit(({ exitCode }) => {
		session.alive = false;
		session.exitCode = typeof exitCode === 'number' ? exitCode : null;
		session.pendingAuthPrompt = null;
		// info 清空服务端观察者：会话已死，观察者不应继续持有输出缓冲
		session.observers.clear();
		flushPendingBroadcast(session);
		broadcastToSubscribers(session, 'term:exit', id, session.exitCode);
		broadcastListChanged();
		// info 生命周期推进：退出后输出仍保留（一次性命令的 detached 接管）
		session.lifecycle = reduceTerminalLifecycle(session.lifecycle, { type: 'exit' });
		// info 退出后不再升级强杀：残留子进程的输出应继续被会话缓冲接管
		if (session.teardownTimers.escalation) {
			clearTimeout(session.teardownTimers.escalation);
			session.teardownTimers.escalation = null;
		}
		const plan = planTerminalTeardown(os.platform());
		if (session.detachedOnExit) {
			// info 一次性命令：保留输出窗口，晚到的孤儿输出仍可被读取
			scheduleSessionDispose(session, plan.detachedRetainMs);
		} else if (session.lifecycle.killRequested) {
			// info 显式关闭：待广播输出冲刷完再释放，避免删表前丢尾块
			scheduleSessionDispose(session, plan.outputDrainMs);
		}
	});
	broadcastListChanged();
	return toInfo(session);
}

// 向会话写入数据；会话不存在或已退出时返回 false
export function writeTerminalSession(id: string, data: string): boolean {
	const s = sessions.get(id);
	// info 收尾中的会话拒绝写入：与「关闭即不可操作」语义一致
	if (!s || !s.alive || s.lifecycle.phase !== 'running') {
		return false;
	}
	try {
		resetSessionAuthPromptState(s);
		s.lastActivity = Date.now();
		s.pty.write(data);
		return true;
	} catch {
		return false;
	}
}

/**
 * 提交一行命令（按平台补行结束符）。
 * Windows conpty 下 PSReadLine 只把 CR 视为「提交」，LF 会被当作插入换行
 * （产生续行提示符，命令不执行）；POSIX 壳用 LF。
 * @param id 会话 id
 * @param text 命令文本（不含行结束符）
 * @returns 是否写入成功
 */
export function writeTerminalLine(id: string, text: string): boolean {
	return writeTerminalSession(id, text + (IS_WINDOWS ? '\r\n' : '\n'));
}

// 响应当前待处理的认证提示（写入密码/口令）
export function respondToTerminalSessionAuthPrompt(id: string, data: string): boolean {
	const s = sessions.get(id);
	if (!s || !s.alive || !s.pendingAuthPrompt || s.lifecycle.phase !== 'running') {
		return false;
	}
	try {
		resetSessionAuthPromptState(s);
		s.pty.write(data);
		return true;
	} catch {
		return false;
	}
}

// 调整会话终端尺寸
export function resizeTerminalSession(id: string, cols: number, rows: number): boolean {
	const s = sessions.get(id);
	if (!s || !s.alive) {
		return false;
	}
	const c = Math.max(2, Math.floor(cols));
	const r = Math.max(1, Math.floor(rows));
	try {
		s.pty.resize(c, r);
		s.cols = c;
		s.rows = r;
		return true;
	} catch {
		return false;
	}
}

// 终止会话：先请求关闭并等待退出事件，冲刷输出后再删表（必要时按进程树强杀）
export function killTerminalSession(id: string): boolean {
	const s = sessions.get(id);
	if (!s) {
		return false;
	}
	const plan = planTerminalTeardown(os.platform());
	const next = reduceTerminalLifecycle(s.lifecycle, { type: 'kill' });
	// info 已退出的会话被显式关闭：无需等待，直接释放
	if (next.phase === 'disposed') {
		disposeSession(s);
		return true;
	}
	s.lifecycle = next;
	clearSessionTimers(s);
	try {
		s.pty.kill();
	} catch {
		/* 进程可能已退出，忽略 */
	}
	// info 退出事件迟迟不到时升级为进程树强杀（Windows ConPTY 子进程）
	s.teardownTimers.escalation = scheduleUnrefTimer(() => {
		s.teardownTimers.escalation = null;
		s.lifecycle = reduceTerminalLifecycle(s.lifecycle, { type: 'escalate' });
		forceKillSessionTree(s);
	}, plan.forceKillDelayMs);
	// info 硬截止：退出事件始终缺失时也必须清理，避免会话表永久残留
	s.teardownTimers.dispose = scheduleUnrefTimer(() => {
		s.teardownTimers.dispose = null;
		disposeSession(s);
	}, plan.forceKillDelayMs + plan.outputDrainMs);
	return true;
}

// 清理孤儿会话，返回清理数量
// info 窗口会话：无存活订阅者即回收（现状语义）；agent 会话：归属窗口已销毁且无存活订阅者才回收
// info aliveWinIds：全部存活窗口 id 集合（窗口工厂在窗口销毁时传入），用于 agent 会话归属判定
export function reapIdleTerminalSessions(aliveWinIds?: ReadonlySet<string>): number {
	// 组装判定视图，孤儿筛选逻辑由 reapCore 纯函数承担
	const views = [...sessions.values()].map((s) => ({
		id: s.id,
		subscribers: s.subscribers,
		origin: s.origin,
		ownerWinId: s.ownerWinId,
	}));
	const orphanIds = selectOrphanTerminalSessionIds(views, aliveWinIds);
	let killed = 0;
	for (const id of orphanIds) {
		if (killTerminalSession(id)) {
			killed += 1;
		}
	}
	return killed;
}

/** 空闲回收默认阈值（毫秒）：用户设置「终端会话空闲回收」默认 10 分钟 */
export const TERMINAL_IDLE_REAP_DEFAULT_MS = 10 * 60 * 1000;

/**
 * 读取空闲回收阈值（毫秒）：terminal.idleReapMinutes（复用 terminalSettingsCore 同一归一）。
 * 0 或负数表示禁用空闲回收。
 */
function readIdleReapMs(): number {
	try {
		// info 惰性 require：settingsRpc 携带主进程完整启动链，静态引入会拖垮纯 Node 测试环境
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const { readTerminalSettings } = require('./terminalSettingsCore') as {
			readTerminalSettings: () => { idleReapMinutes: number };
		};
		return readTerminalSettings().idleReapMinutes * 60 * 1000;
	} catch {
		/* 设置不可读时用默认值 */
	}
	return TERMINAL_IDLE_REAP_DEFAULT_MS;
}

/** 周期扫描：按设置阈值回收无订阅者的空闲会话；无会话时停摆 */
function idleReapTick(): void {
	idleReapTimer = null;
	if (sessions.size === 0) {
		return;
	}
	const idleMs = readIdleReapMs();
	if (idleMs > 0) {
		const views = [...sessions.values()].map((s) => ({
			id: s.id,
			subscribers: s.subscribers,
			origin: s.origin,
			ownerWinId: s.ownerWinId,
			lastActivity: s.lastActivity,
		}));
		const idleIds = selectIdleTerminalSessionIds(views, idleMs, Date.now());
		for (const id of idleIds) {
			killTerminalSession(id);
		}
	}
	scheduleIdleReapTimer();
}

/**
 * 安排下一次空闲扫描（unref 不阻止退出）。
 * 间隔取阈值 1/4（夹取 5s~60s）：会话创建后 shell 启动输出会刷新 lastActivity，
 * 若扫描间隔等于阈值，首个 tick 常差几十毫秒未达阈值而整体延后一个周期。
 */
function scheduleIdleReapTimer(): void {
	if (idleReapTimer) {
		return;
	}
	if (sessions.size === 0) {
		return;
	}
	const idleMs = Math.max(readIdleReapMs(), 0);
	const interval = idleMs > 0 ? Math.min(Math.max(Math.floor(idleMs / 4), 5_000), 60_000) : 60_000;
	idleReapTimer = scheduleUnrefTimer(idleReapTick, interval);
}

// 列出全部会话信息；传入 ownerWinId 时按窗口过滤（仅 agent 会话与归属窗口会话可见）
export function listTerminalSessions(
	filter?: { ownerWinId?: string },
): TerminalSessionInfo[] {
	const all = [...sessions.values()].map(toInfo);
	if (filter && typeof filter.ownerWinId === 'string') {
		return filterTerminalSessionsForWindow(all, filter.ownerWinId);
	}
	return all;
}

// 按 id 获取会话信息
export function getTerminalSession(id: string): TerminalSessionInfo | null {
	const s = sessions.get(id);
	return s ? toInfo(s) : null;
}

// 按 id 读取会话归属视图（RPC 归属校验用；会话不存在时返回 null）
export function getTerminalSessionScope(id: string): TerminalSessionScopeView | null {
	const s = sessions.get(id);
	if (!s) {
		return null;
	}
	return { origin: s.origin, ownerWinId: s.ownerWinId };
}

// 终端缓冲切片
export type TerminalBufferSlice = {
	id: string;
	content: string;
	seq: number;
	alive: boolean;
	exitCode: number | null;
	bufferBytes: number;
	authPrompt: TerminalSessionAuthPrompt | null;
};

// 一次性命令执行结果
export type TerminalOneShotCommandResult = {
	id: string;
	exitCode: number | null;
	output: string;
	timedOut: boolean;
	sessionKept: boolean;
	alive: boolean;
};

// 等待会话退出的结果
export type TerminalWaitForExitResult = {
	id: string;
	exitCode: number | null;
	output: string;
	timedOut: boolean;
	authPrompt: TerminalSessionAuthPrompt | null;
	sessionKept: boolean;
	alive: boolean;
};

// 读取会话输出缓冲（默认末尾 16KB，可指定上限）
export function getTerminalBuffer(id: string, maxBytes?: number): TerminalBufferSlice | null {
	const s = sessions.get(id);
	if (!s) {
		return null;
	}
	const cap = Math.max(256, Math.min(Math.floor(maxBytes ?? 16_384), MAX_BUFFER_BYTES));
	const content = s.buffer.length <= cap ? s.buffer : s.buffer.slice(s.buffer.length - cap);
	return {
		id: s.id,
		content,
		seq: s.seq,
		alive: s.alive,
		exitCode: s.exitCode,
		bufferBytes: Buffer.byteLength(s.buffer, 'utf8'),
		authPrompt: s.pendingAuthPrompt,
	};
}

// 每个 webContents 的销毁清理回调表，避免重复注册
const destroyedHandlersByContents = new WeakMap<WebContents, () => void>();

// 订阅会话输出；返回当前缓冲切片，会话不存在时返回 null
export function subscribeToSession(id: string, contents: WebContents): TerminalBufferSlice | null {
	const s = sessions.get(id);
	if (!s) {
		return null;
	}
	s.subscribers.add(contents);
	s.lastActivity = Date.now();
	if (!destroyedHandlersByContents.has(contents)) {
		const cleanup = () => {
			for (const session of sessions.values()) {
				session.subscribers.delete(contents);
			}
			destroyedHandlersByContents.delete(contents);
		};
		destroyedHandlersByContents.set(contents, cleanup);
		contents.once('destroyed', cleanup);
	}
	return {
		id: s.id,
		content: s.buffer,
		seq: s.seq,
		alive: s.alive,
		exitCode: s.exitCode,
		bufferBytes: Buffer.byteLength(s.buffer, 'utf8'),
		authPrompt: s.pendingAuthPrompt,
	};
}

// 取消订阅会话输出
export function unsubscribeFromSession(id: string, contents: WebContents): void {
	const s = sessions.get(id);
	if (!s) {
		return;
	}
	s.subscribers.delete(contents);
}

/**
 * 订阅会话输出增量（服务端通道；主进程侧使用）。
 * @param id 会话 id
 * @param observer 观察者回调
 * @returns 注销函数；会话不存在时返回 null
 */
export function observeSession(id: string, observer: TerminalSessionObserver): (() => void) | null {
	const s = sessions.get(id);
	if (!s) {
		return null;
	}
	s.observers.add(observer);
	return () => {
		s.observers.delete(observer);
	};
}

/**
 * 读取会话退出码。
 * @param id 会话 id
 * @returns 退出码；会话不存在或未退出时为 null
 */
export function getTerminalSessionExitCode(id: string): number | null {
	const s = sessions.get(id);
	if (!s) {
		return null;
	}
	return s.exitCode;
}

/**
 * 更新会话工作目录快照（会话内目录切换后回写）。
 * @param id 会话 id
 * @param cwd 新的工作目录
 * @returns 是否更新成功
 */
export function setTerminalSessionCwd(id: string, cwd: string): boolean {
	const s = sessions.get(id);
	if (!s || !cwd) {
		return false;
	}
	s.cwd = cwd;
	broadcastListChanged();
	return true;
}

// 重命名会话标题
export function renameTerminalSession(id: string, title: string): boolean {
	const s = sessions.get(id);
	if (!s) {
		return false;
	}
	const next = title.trim();
	if (!next) {
		return false;
	}
	s.title = next;
	broadcastListChanged();
	return true;
}

// 用户取消认证弹窗时清理挂起提示（重置检测状态，后续提示可再次触发）
export function clearTerminalAuthPrompt(id: string): boolean {
	const s = sessions.get(id);
	if (!s) {
		return false;
	}
	resetSessionAuthPromptState(s);
	return true;
}

/**
 * 启动一个短命会话、提交命令后即返回，等待其退出（或超时后强杀）由调用方决定。
 * 适合 agent 的一次性命令执行动作：不需要持续交互时无副作用地执行命令。
 * 会话固定 origin='agent'（任意窗口可见；归属派发窗口）。
 */
export function startOneShotCommandSession(opts: {
	command: string;
	cwd?: string;
	shell?: string;
	cols?: number;
	rows?: number;
	ownerWinId?: string | null;
}): TerminalSessionInfo {
	const info = createTerminalSession({
		cwd: opts.cwd,
		shell: opts.shell,
		cols: opts.cols,
		rows: opts.rows,
		title: '(one-shot) ' + opts.command.slice(0, 40),
		origin: 'agent',
		ownerWinId: opts.ownerWinId ?? null,
	});
	// info 一次性命令：退出后进入 detached 输出保留窗口，晚到的残留输出仍可读取
	const created = sessions.get(info.id);
	if (created) {
		created.detachedOnExit = true;
	}
	const cr = IS_WINDOWS ? '\r\n' : '\n';
	const submitted = writeTerminalSession(info.id, opts.command + cr + (IS_WINDOWS ? 'exit\r\n' : 'exit\n'));
	if (!submitted) {
		killTerminalSession(info.id);
		throw new Error('Failed to submit one-shot command to terminal session.');
	}
	return info;
}

// 执行一次性命令并等待退出或超时，返回完整输出
export async function runOneShotCommand(opts: {
	command: string;
	cwd?: string;
	shell?: string;
	timeoutMs?: number;
	cols?: number;
	rows?: number;
	preserveOnTimeout?: boolean;
	ownerWinId?: string | null;
}): Promise<TerminalOneShotCommandResult> {
	const info = startOneShotCommandSession(opts);
	const session = sessions.get(info.id)!;
	const timeoutMs = Math.max(500, Math.min(opts.timeoutMs ?? 120_000, 600_000));
	return await new Promise<TerminalOneShotCommandResult>((resolve) => {
		// 是否已结算（防止超时与退出双重 resolve）
		let settled = false;
		const timer = setTimeout(() => {
			if (settled) {
				return;
			}
			settled = true;
			const slice = getTerminalBuffer(info.id, MAX_BUFFER_BYTES);
			if (opts.preserveOnTimeout) {
				resolve({
					id: info.id,
					exitCode: slice?.exitCode ?? session.exitCode,
					output: slice?.content ?? '',
					timedOut: true,
					sessionKept: true,
					alive: slice?.alive ?? session.alive,
				});
				return;
			}
			// info 超时关闭走收尾状态机：等待退出并冲刷输出后再删表（不在此处立即 delete）
			killTerminalSession(info.id);
			resolve({
				id: info.id,
				exitCode: null,
				output: slice?.content ?? '',
				timedOut: true,
				sessionKept: false,
				alive: false,
			});
		}, timeoutMs);
		const disposeExit = session.pty.onExit(({ exitCode }) => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timer);
			disposeExit.dispose();
			// info 退出前先冲刷攒批输出，确保返回文本包含最后一个数据块
			flushPendingBroadcast(session);
			const slice = getTerminalBuffer(info.id, MAX_BUFFER_BYTES);
			// info 输出由会话 detached 窗口接管，不在此处删表
			session.detachedOnExit = true;
			resolve({
				id: info.id,
				exitCode: typeof exitCode === 'number' ? exitCode : null,
				output: slice?.content ?? '',
				timedOut: false,
				sessionKept: false,
				alive: false,
			});
		});
	});
}

// 创建会话并运行到退出/认证提示/超时，按保留策略决定是否保留会话
export async function runTerminalSessionToExit(opts: {
	createOpts: TerminalSessionCreateOpts;
	timeoutMs?: number;
	preserveOnTimeout?: boolean;
	preserveOnAuthPrompt?: boolean;
}): Promise<TerminalWaitForExitResult> {
	const info = createTerminalSession(opts.createOpts);
	const session = sessions.get(info.id)!;
	const timeoutMs = Math.max(500, Math.min(opts.timeoutMs ?? 120_000, 600_000));
	const deadline = Date.now() + timeoutMs;
	// finally 时是否强杀会话（保留策略命中时不杀）
	let shouldKillOnFinally = true;
	try {
		while (Date.now() < deadline) {
			if (session.pendingAuthPrompt) {
				if (opts.preserveOnAuthPrompt) {
					shouldKillOnFinally = false;
				}
				return {
					id: info.id,
					exitCode: null,
					output: getTerminalBuffer(info.id, MAX_BUFFER_BYTES)?.content ?? '',
					timedOut: false,
					authPrompt: session.pendingAuthPrompt,
					sessionKept: opts.preserveOnAuthPrompt === true,
					alive: session.alive,
				};
			}
			if (!session.alive) {
				const slice = getTerminalBuffer(info.id, MAX_BUFFER_BYTES);
				return {
					id: info.id,
					exitCode: session.exitCode,
					output: slice?.content ?? '',
					timedOut: false,
					authPrompt: null,
					sessionKept: false,
					alive: false,
				};
			}
			await delay(120);
		}
		if (opts.preserveOnTimeout) {
			shouldKillOnFinally = false;
		}
		return {
			id: info.id,
			exitCode: null,
			output: getTerminalBuffer(info.id, MAX_BUFFER_BYTES)?.content ?? '',
			timedOut: true,
			authPrompt: session.pendingAuthPrompt,
			sessionKept: opts.preserveOnTimeout === true,
			alive: session.alive,
		};
	} finally {
		if (shouldKillOnFinally) {
			killTerminalSession(info.id);
		}
	}
}

// 会话实体转对外信息
function toInfo(s: Session): TerminalSessionInfo {
	return {
		id: s.id,
		title: s.title,
		cwd: s.cwd,
		shell: s.shell,
		cols: s.cols,
		rows: s.rows,
		alive: s.alive,
		bufferBytes: Buffer.byteLength(s.buffer, 'utf8'),
		createdAt: s.createdAt,
		pid: s.pty.pid,
		origin: s.origin,
		ownerWinId: s.ownerWinId,
		phase: s.lifecycle.phase,
	};
}

// 按 shell 路径生成默认会话标题（取可执行名并去掉 .exe 后缀）
function defaultTitleForShell(shellPath: string): string {
	const base = shellPath.replace(/\\/g, '/').split('/').pop() ?? shellPath;
	return base.replace(/\.exe$/i, '');
}

// 检测输出中的认证提示；命中且配置了自动填充时先尝试自动写入密码
function maybeHandleAuthPrompt(session: Session, chunk: string): TerminalSessionAuthPrompt | null {
	session.recentOutputTail = appendTerminalAuthPromptTail(session.recentOutputTail, chunk);
	const detected = detectTerminalAuthPrompt(session.recentOutputTail);
	if (!detected) {
		session.pendingAuthPrompt = null;
		return null;
	}

	if (session.passwordAutofill && session.passwordAutofillCount < MAX_PASSWORD_AUTOFILL_ATTEMPTS) {
		try {
			session.passwordAutofillCount += 1;
			resetSessionAuthPromptState(session);
			session.pty.write(session.passwordAutofill + '\r');
			return null;
		} catch {
			/* ignore */
		}
	}

	const nextPrompt: TerminalSessionAuthPrompt = {
		prompt: detected.prompt,
		kind: detected.kind,
		seq: session.seq,
	};
	session.pendingAuthPrompt = nextPrompt;
	return nextPrompt;
}

// 重置会话的认证提示检测状态
function resetSessionAuthPromptState(session: Session): void {
	session.pendingAuthPrompt = null;
	session.recentOutputTail = '';
}
