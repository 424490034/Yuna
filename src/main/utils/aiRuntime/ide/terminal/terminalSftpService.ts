/**
 * 终端 SFTP 远程文件服务（纯服务层）。
 *
 * 基于 SSH Profile 建立与维护 SFTP 连接，提供目录浏览、上传下载、
 * 重命名/删除、远程编辑会话（本地临时文件 + 变更自动回传）等能力。
 */

import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, watch, type FSWatcher } from 'node:fs';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { shell } from 'electron';
import SftpClient from 'ssh2-sftp-client';
import { getTerminalProfilePassword } from './terminalProfileSecrets';
// 连接池策略：并发上限、空闲回收与断链退避
import { createSshPool } from '../ssh/sshPoolCore';
import { joinSshRemotePath, normalizeSshRemotePath } from '../ssh/sshRemotePathCore';
// 远端写入预检与同目录临时路径（保证原子 rename 且不跨文件系统）
import { buildRemoteWriteTempPath, evaluateRemoteWritePrecheck } from '../ssh/remoteWriteGuardCore';
import {
	planSftpTunnel,
	resolveEffectiveSftpTarget,
	spawnSshTunnel,
	stopSshTunnel,
	type SftpEffectiveTarget,
} from './terminalSftpTunnel';

/* eslint-disable @typescript-eslint/no-require-imports -- ssh2 常量为无类型声明的 CJS 模块，按要求以 require 方式加载 */
const {
	SUPPORTED_CIPHER,
	SUPPORTED_COMPRESSION,
	SUPPORTED_KEX,
	SUPPORTED_MAC,
	SUPPORTED_SERVER_HOST_KEY,
} = require('ssh2/lib/protocol/constants');
/* eslint-enable @typescript-eslint/no-require-imports */

// SFTP 连接使用的 Profile 快照
export type TerminalSftpProfileSnapshot = {
	id: string;
	name?: string;
	kind: 'local' | 'ssh';
	sshHost: string;
	sshPort: number;
	sshUser: string;
	sshIdentityFile?: string;
	sshIdentityFiles?: string[];
	sshAuthMode?: string;
	sshProxyCommand?: string;
	sshJumpHost?: string;
	sshReadyTimeout?: number;
	sshKeepAliveInterval?: number;
	sshKeepAliveCountMax?: number;
	sshAlgorithms?: {
		cipher?: string[];
		kex?: string[];
		hmac?: string[];
		serverHostKey?: string[];
		compression?: string[];
	};
};

// SFTP 目录列表条目
export type TerminalSftpListEntry = {
	name: string;
	fullPath: string;
	type: string;
	size: number;
	modifyTime: number;
	/** POSIX 权限位（宿主返回时记录，覆盖写用于保留原权限） */
	mode?: number;
	rights?: {
		user?: string;
		group?: string;
		other?: string;
	};
};

// SFTP 连接实体
type TerminalSftpConnection = {
	id: string;
	client: SftpClient;
	profile: TerminalSftpProfileSnapshot;
	editSessionIds: Set<string>;
	// 跳板/代理隧道子进程（无隧道时缺省）
	tunnel?: ChildProcess;
};

// 远程编辑会话实体
type TerminalSftpEditSession = {
	id: string;
	connectionId: string;
	remotePath: string;
	localPath: string;
	tempRoot: string;
	mode: number | null;
	watcher: FSWatcher;
	timer: NodeJS.Timeout | null;
};

// 全部活跃 SFTP 连接
const connections = new Map<string, TerminalSftpConnection>();
// 连接池策略：同目标并发上限与空闲回收
const sftpPool = createSshPool();
// 空闲回收阈值（与连接池默认值一致）
const SFTP_IDLE_EVICTION_MS = 10 * 60 * 1000;
// connectionId -> 池内连接编号
const poolLeaseByConnectionId = new Map<string, string>();
// 池内连接编号 -> connectionId
const connectionIdByPoolLease = new Map<string, string>();
// 全部活跃远程编辑会话
const editSessions = new Map<string, TerminalSftpEditSession>();
// ssh2 支持的算法集合（用于过滤 Profile 中不支持的算法）
const SUPPORTED_SFTP_ALGORITHMS = {
	cipher: new Set<string>(SUPPORTED_CIPHER),
	kex: new Set<string>(SUPPORTED_KEX),
	hmac: new Set<string>(SUPPORTED_MAC),
	serverHostKey: new Set<string>(SUPPORTED_SERVER_HOST_KEY),
	compression: new Set<string>(SUPPORTED_COMPRESSION),
} as const;

// 打开 SFTP 连接；缺少凭据时返回需要认证的状态
export async function openTerminalSftpConnection(
	profile: TerminalSftpProfileSnapshot,
	options?: { passwordOverride?: string | null }
): Promise<
	| { ok: true; connectionId: string; initialPath: string }
	| {
			ok: false;
			error: string;
			authRequired?: { kind: 'password' | 'passphrase'; prompt: string };
			retryAfterMs?: number;
		}
> {
	if (!profile || profile.kind !== 'ssh') {
		return { ok: false, error: 'SFTP 仅支持 SSH 连接。' };
	}
	// info 跳板/代理来自 Profile 显式配置或 ssh_config，合并后在连接前校验
	const target = resolveEffectiveSftpTarget(profile);
	const tunnelPlan = planSftpTunnel(target);
	if (tunnelPlan.kind === 'invalid') {
		return { ok: false, error: `SSH 跳板/代理配置无效：${tunnelPlan.reason}` };
	}

	// 密码来源：调用方覆盖值 > Profile 存储密码
	const password = options?.passwordOverride?.trim() || getTerminalProfilePassword(profile.id) || '';
	const identityFile = resolveIdentityFile(profile);
	const agent = resolveAgentPath();
	const missingAuthState = resolveMissingAuthState(profile, password, identityFile, agent);
	if (missingAuthState === 'missing-public-key') {
		return { ok: false, error: '当前 SSH 配置没有可用的私钥文件。' };
	}
	if (missingAuthState === 'missing-agent') {
		return { ok: false, error: '当前 SSH 配置需要 SSH agent，但系统没有可用的 agent。' };
	}
	if (missingAuthState) {
		return {
			ok: false,
			error: '需要密码',
			authRequired: {
				kind: missingAuthState,
				prompt: buildAuthPromptText(missingAuthState, profile),
			},
		};
	}

	const client = new SftpClient(`ide-sftp:${target.user}@${target.host}`);
	// info 连接池：先回收空闲连接，再申请并发名额，超限直接拒绝
	await sweepIdleSftpConnections();
	const lease = sftpPool.acquire({
		host: target.host,
		port: target.port,
		user: target.user,
	});
	if (!lease) {
		return { ok: false, error: '同一 SSH 目标的并发连接数已达上限。' };
	}
	// info 跳板/代理隧道：先起 stdio 管道，再由 SFTP 客户端在隧道上完成目标认证
	const tunnel = tunnelPlan.kind === 'command' ? spawnSshTunnel(tunnelPlan) : null;
	if (tunnelPlan.kind === 'command' && !tunnel) {
		sftpPool.release(lease.connectionId);
		return { ok: false, error: 'SSH 跳板/代理隧道进程启动失败。' };
	}
	try {
		await client.connect(
			buildConnectionConfig({ profile, identityFile, password, agent, target, sock: tunnel?.sock })
		);
		const initialPath = normalizeSshRemotePath((await client.cwd().catch(() => '/')) || '/');
		const connectionId = randomUUID();
		connections.set(connectionId, {
			id: connectionId,
			client,
			profile,
			editSessionIds: new Set(),
			...(tunnel ? { tunnel: tunnel.child } : {}),
		});
		poolLeaseByConnectionId.set(connectionId, lease.connectionId);
		connectionIdByPoolLease.set(lease.connectionId, connectionId);
		// info 运行期断连：标记连接池失败并清理映射，渲染层可据此显示退避倒计时
		const onLost = (): void => handleConnectionLost(connectionId);
		if (typeof client.on === 'function') {
			client.on('error', onLost);
			client.on('close', onLost);
		}
		return { ok: true, connectionId, initialPath };
	} catch (error) {
		stopSshTunnel(tunnel?.child);
		await safeEnd(client);
		const message = error instanceof Error ? error.message : String(error);
		if (isAuthenticationError(message)) {
			sftpPool.release(lease.connectionId);
			const authKind = identityFile && (profile.sshAuthMode === 'publicKey' || profile.sshAuthMode === 'auto') ? 'passphrase' : 'password';
			return {
				ok: false,
				error: message,
				authRequired: {
					kind: authKind,
					prompt: buildAuthPromptText(authKind, profile),
				},
			};
		}
		// info 连接失败按目标累计退避，调用方据此延迟重试
		sftpPool.markBroken(lease.connectionId);
		return {
			ok: false,
			error: message,
			retryAfterMs: sftpPool.nextRetryDelayForTarget({
				host: target.host,
				port: target.port,
				user: target.user,
			}),
		};
	}
}

// 运行期连接丢失：标记池内失败并移除会话映射，保留退避计数供 UI 读取
function handleConnectionLost(connectionId: string): void {
	const connection = connections.get(connectionId);
	if (!connection) {
		return;
	}
	for (const editSessionId of connection.editSessionIds) {
		closeEditSession(editSessionId);
	}
	connections.delete(connectionId);
	stopSshTunnel(connection.tunnel);
	const leaseId = poolLeaseByConnectionId.get(connectionId);
	if (leaseId) {
		sftpPool.markBroken(leaseId);
		poolLeaseByConnectionId.delete(connectionId);
		connectionIdByPoolLease.delete(leaseId);
	}
	void safeEnd(connection.client);
}

// 读取目标当前退避延迟（毫秒），供渲染层显示倒计时与手动重试
export function getTerminalSftpReconnectDelay(
	profile: TerminalSftpProfileSnapshot,
): number {
	if (!profile || profile.kind !== 'ssh') {
		return 0;
	}
	const target = resolveEffectiveSftpTarget(profile);
	return sftpPool.nextRetryDelayForTarget({
		host: target.host,
		port: target.port,
		user: target.user,
	});
}

// 关闭 SFTP 连接并级联关闭其编辑会话
export async function closeTerminalSftpConnection(connectionId: string): Promise<boolean> {
	const connection = connections.get(connectionId);
	if (!connection) {
		return false;
	}
	for (const editSessionId of connection.editSessionIds) {
		closeEditSession(editSessionId);
	}
	connections.delete(connectionId);
	stopSshTunnel(connection.tunnel);
	// info 归还池名额
	const leaseId = poolLeaseByConnectionId.get(connectionId);
	if (leaseId) {
		sftpPool.release(leaseId);
		poolLeaseByConnectionId.delete(connectionId);
		connectionIdByPoolLease.delete(leaseId);
	}
	await safeEnd(connection.client);
	return true;
}

// 列出远程目录
export async function listTerminalSftpDirectory(
	connectionId: string,
	remotePath: string
): Promise<TerminalSftpListEntry[]> {
	const connection = requireConnection(connectionId);
	const targetPath = normalizeSshRemotePath(remotePath);
	const entries = (await connection.client.list(targetPath)) as unknown as Array<Record<string, unknown>>;
	return entries.map((entry) => mapListEntry(targetPath, entry));
}

// 查询远程路径状态
export async function statTerminalSftpPath(
	connectionId: string,
	remotePath: string
): Promise<TerminalSftpListEntry> {
	const connection = requireConnection(connectionId);
	const targetPath = normalizeSshRemotePath(remotePath);
	const stats = (await connection.client.stat(targetPath)) as unknown as Record<string, unknown>;
	const type = inferStatType(stats);
	return {
		name: basenameRemote(targetPath),
		fullPath: targetPath,
		type,
		size: numericOrZero(stats.size),
		modifyTime: numericOrZero(stats.modifyTime),
		...(typeof stats.mode === 'number' ? { mode: stats.mode } : {}),
		rights: mapRights(stats),
	};
}

// 解析远程真实路径
export async function resolveTerminalSftpRealPath(connectionId: string, remotePath: string): Promise<string> {
	const connection = requireConnection(connectionId);
	const targetPath = normalizeSshRemotePath(remotePath);
	const resolved = await connection.client.realPath(targetPath);
	return normalizeSshRemotePath(resolved || targetPath);
}

// 创建远程目录
export async function createTerminalSftpDirectory(connectionId: string, remotePath: string): Promise<void> {
	const connection = requireConnection(connectionId);
	await connection.client.mkdir(normalizeSshRemotePath(remotePath), false);
}

// 删除远程路径（目录或文件，可递归）
export async function deleteTerminalSftpPath(connectionId: string, remotePath: string, recursive = false): Promise<void> {
	const connection = requireConnection(connectionId);
	const targetPath = normalizeSshRemotePath(remotePath);
	const sftp = connection.client as SftpClient & { lstat?: (remotePath: string) => Promise<unknown> };
	const rawStats = typeof sftp.lstat === 'function' ? await sftp.lstat(targetPath) : await connection.client.stat(targetPath);
	const stats = rawStats as unknown as Record<string, unknown>;
	if (stats.isDirectory) {
		await connection.client.rmdir(targetPath, recursive);
		return;
	}
	await connection.client.delete(targetPath, true);
}

// 重命名远程路径（优先原子 posixRename；服务端不支持时回退 rename）
export async function renameTerminalSftpPath(
	connectionId: string,
	fromPath: string,
	toPath: string
): Promise<void> {
	const connection = requireConnection(connectionId);
	const from = normalizeSshRemotePath(fromPath);
	const to = normalizeSshRemotePath(toPath);
	try {
		await connection.client.posixRename(from, to);
	} catch (error) {
		// info 部分服务端未实现 OpenSSH posix-rename 扩展：回退标准 rename
		try {
			await connection.client.rename(from, to);
		} catch {
			throw error;
		}
	}
}

// 修改远程路径权限（覆盖写保留原文件的 POSIX 权限位）
export async function chmodTerminalSftpPath(
	connectionId: string,
	remotePath: string,
	mode: number
): Promise<void> {
	const connection = requireConnection(connectionId);
	await connection.client.chmod(normalizeSshRemotePath(remotePath), mode);
}

// 远端写入目标状态（不存在时为 null）
type TerminalSftpWriteTarget = {
	type: string;
	mode?: number;
};

// 上传单个文件：同目录临时文件上传后原子 rename，失败清理临时文件
export async function uploadTerminalSftpFile(
	connectionId: string,
	localPath: string,
	remotePath: string
): Promise<void> {
	const connection = requireConnection(connectionId);
	await ensureLocalFile(localPath);
	const targetPath = normalizeSshRemotePath(remotePath);
	const current = await readRemoteWriteTarget(connection, targetPath);
	const precheck = evaluateRemoteWritePrecheck({
		targetPath,
		exists: current !== null,
		...(current ? { currentType: current.type } : {}),
	});
	if (!precheck.ok) {
		// info 目录/符号链接/FIFO 等特殊类型一律拒绝直写
		throw new Error(precheck.message);
	}

	const tempPath = buildRemoteWriteTempPath(targetPath, randomUUID());
	// info 上传前即标记：上传中断可能留下半截临时文件，失败路径统一清理
	let tempPending = true;
	try {
		await connection.client.put(localPath, tempPath);
		// info rename 会替换 inode：覆盖已有文件前把原权限位带到临时文件
		if (current && typeof current.mode === 'number') {
			await connection.client.chmod(tempPath, current.mode & 0o7777);
		}
		await renameTerminalSftpPath(connectionId, tempPath, targetPath);
		tempPending = false;
	} catch (error) {
		throw describeAtomicUploadError(error, targetPath);
	} finally {
		// info 失败路径清理临时文件，避免远端残留
		if (tempPending) {
			await connection.client.delete(tempPath, true).catch(() => undefined);
		}
	}
}

// 读取远端写入目标状态：不存在返回 null，非「无此文件」错误直接抛出
async function readRemoteWriteTarget(
	connection: TerminalSftpConnection,
	targetPath: string
): Promise<TerminalSftpWriteTarget | null> {
	const sftp = connection.client as SftpClient & { lstat?: (remotePath: string) => Promise<unknown> };
	let rawStats: unknown;
	try {
		rawStats = typeof sftp.lstat === 'function' ? await sftp.lstat(targetPath) : await connection.client.stat(targetPath);
	} catch (error) {
		if (isRemotePathMissingError(error)) {
			return null;
		}
		throw error;
	}
	const stats = rawStats as Record<string, unknown>;
	return {
		type: inferStatType(stats),
		...(typeof stats.mode === 'number' ? { mode: stats.mode } : {}),
	};
}

// 判断错误是否为远端路径不存在
function isRemotePathMissingError(error: unknown): boolean {
	const record = error as { code?: unknown; message?: unknown } | null;
	if (record && (record.code === 'ENOENT' || record.code === 2)) {
		return true;
	}
	const message = error instanceof Error ? error.message : typeof record?.message === 'string' ? record.message : '';
	return /no such file|not found|no such path/i.test(message);
}

// 原子写入失败错误：跨文件系统与权限不足给出明确提示
function describeAtomicUploadError(error: unknown, targetPath: string): Error {
	const record = error as { code?: unknown; message?: unknown } | null;
	const rawMessage =
		error instanceof Error ? error.message : typeof record?.message === 'string' ? record.message : String(error);
	if (record?.code === 'EXDEV' || /cross-device|EXDEV/i.test(rawMessage)) {
		return new Error(`远端原子写入失败：跨文件系统无法原子 rename（${targetPath}）：${rawMessage}`);
	}
	if (record?.code === 'EACCES' || record?.code === 3 || /permission denied|EACCES/i.test(rawMessage)) {
		return new Error(`远端原子写入失败：权限不足（${targetPath}）：${rawMessage}`);
	}
	return new Error(`远端原子写入失败（${targetPath}）：${rawMessage}`);
}

// 上传整个目录
export async function uploadTerminalSftpDirectory(
	connectionId: string,
	localPath: string,
	remotePath: string
): Promise<void> {
	const connection = requireConnection(connectionId);
	await ensureLocalDirectory(localPath);
	await connection.client.uploadDir(localPath, normalizeSshRemotePath(remotePath));
}

// 下载单个文件
export async function downloadTerminalSftpFile(
	connectionId: string,
	remotePath: string,
	localPath: string
): Promise<void> {
	const connection = requireConnection(connectionId);
	mkdirSync(path.dirname(localPath), { recursive: true });
	await connection.client.get(normalizeSshRemotePath(remotePath), localPath);
}

// 下载整个目录
export async function downloadTerminalSftpDirectory(
	connectionId: string,
	remotePath: string,
	localPath: string
): Promise<void> {
	const connection = requireConnection(connectionId);
	mkdirSync(localPath, { recursive: true });
	await connection.client.downloadDir(normalizeSshRemotePath(remotePath), localPath);
}

// 开启远程编辑会话：下载到本地临时目录并用系统默认程序打开，监听变更自动回传
export async function startTerminalSftpEditSession(
	connectionId: string,
	remotePath: string,
	mode?: number | null
): Promise<{ localPath: string }> {
	const connection = requireConnection(connectionId);
	const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-sftp-edit-'));
	const localPath = path.join(tempRoot, basenameRemote(remotePath));
	await downloadTerminalSftpFile(connectionId, remotePath, localPath);
	await shell.openPath(localPath);

	const editSessionId = randomUUID();
	const editSession: TerminalSftpEditSession = {
		id: editSessionId,
		connectionId,
		remotePath: normalizeSshRemotePath(remotePath),
		localPath,
		tempRoot,
		mode: typeof mode === 'number' ? mode : null,
		watcher: watch(localPath, () => {
			scheduleEditSessionUpload(editSessionId);
		}),
		timer: null,
	};
	editSessions.set(editSessionId, editSession);
	connection.editSessionIds.add(editSessionId);
	return { localPath };
}

// 编辑会话变更防抖回传（700ms 内的连续变更合并为一次上传）
function scheduleEditSessionUpload(editSessionId: string): void {
	const editSession = editSessions.get(editSessionId);
	if (!editSession) {
		return;
	}
	if (editSession.timer) {
		clearTimeout(editSession.timer);
	}
	editSession.timer = setTimeout(async () => {
		const latest = editSessions.get(editSessionId);
		if (!latest) {
			return;
		}
		try {
			await uploadTerminalSftpFile(latest.connectionId, latest.localPath, latest.remotePath);
			if (latest.mode != null) {
				const connection = connections.get(latest.connectionId);
				await connection?.client.chmod(latest.remotePath, latest.mode);
			}
		} catch {
			/* 忽略后台同步失败 */
		}
	}, 700);
}

// 关闭编辑会话并清理监听与定时器
function closeEditSession(editSessionId: string): void {
	const editSession = editSessions.get(editSessionId);
	if (!editSession) {
		return;
	}
	if (editSession.timer) {
		clearTimeout(editSession.timer);
	}
	try {
		editSession.watcher.close();
	} catch {
		/* ignore */
	}
	editSessions.delete(editSessionId);
	const connection = connections.get(editSession.connectionId);
	connection?.editSessionIds.delete(editSessionId);
	// info 清理远程编辑临时目录，避免本地残留
	void fs.rm(editSession.tempRoot, { recursive: true, force: true }).catch(() => undefined);
}

// 获取连接，不存在时抛错
function requireConnection(connectionId: string): TerminalSftpConnection {
	const connection = connections.get(connectionId);
	if (!connection) {
		throw new Error('SFTP 连接已断开，请重新打开面板。');
	}
	// info 每次访问续期，避免活跃连接被空闲回收
	const leaseId = poolLeaseByConnectionId.get(connectionId);
	if (leaseId) {
		sftpPool.keepAlive(leaseId);
	}
	return connection;
}

/**
 * 回收空闲超时的 SFTP 连接
 *
 * 长连接在池内以「占用」状态存在（名额覆盖连接生命周期），
 * 因此以最后使用时间判定空闲，而非池的空闲态回收。
 *
 * @param now 当前时间（可注入测试）
 * @returns 实际关闭的连接数
 */
export async function sweepIdleSftpConnections(now = Date.now()): Promise<number> {
	// info 先回收池内已空闲的短租约（保持策略层语义一致）
	sftpPool.evictIdle(now);
	let closed = 0;
	for (const [leaseId, connectionId] of [...connectionIdByPoolLease.entries()]) {
		const record = sftpPool.get(leaseId);
		if (record && now - record.lastUsedAt < SFTP_IDLE_EVICTION_MS) {
			continue;
		}
		const connection = connections.get(connectionId);
		if (connection) {
			for (const editSessionId of connection.editSessionIds) {
				closeEditSession(editSessionId);
			}
			connections.delete(connectionId);
			stopSshTunnel(connection.tunnel);
			await safeEnd(connection.client);
			closed += 1;
		}
		sftpPool.release(leaseId);
		poolLeaseByConnectionId.delete(connectionId);
		connectionIdByPoolLease.delete(leaseId);
	}
	return closed;
}

// 从 Profile 中解析第一个存在的私钥文件路径
function resolveIdentityFile(profile: TerminalSftpProfileSnapshot): string | null {
	const files = [...(Array.isArray(profile.sshIdentityFiles) ? profile.sshIdentityFiles : []), profile.sshIdentityFile || '']
		.map((item) => String(item || '').trim())
		.filter(Boolean);
	for (const file of files) {
		if (existsSync(file)) {
			return file;
		}
	}
	return null;
}

// 解析 SSH agent 套接字路径（SSH_AUTH_SOCK）
function resolveAgentPath(): string | undefined {
	const value = process.env.SSH_AUTH_SOCK?.trim();
	return value ? value : undefined;
}

// 判定缺失的认证状态（无密码时按认证模式推断需要密码/口令/公钥/agent）
function resolveMissingAuthState(
	profile: TerminalSftpProfileSnapshot,
	password: string,
	identityFile: string | null,
	agent: string | undefined
): 'password' | 'passphrase' | 'missing-public-key' | 'missing-agent' | null {
	if (password) {
		return null;
	}
	const mode = profile.sshAuthMode || 'auto';
	if (mode === 'password' || mode === 'keyboardInteractive') {
		return 'password';
	}
	if (mode === 'agent') {
		return agent ? null : 'missing-agent';
	}
	if (mode === 'publicKey') {
		if (identityFile) {
			return 'passphrase';
		}
		return agent ? null : 'missing-public-key';
	}
	return !identityFile && !agent ? 'password' : null;
}

// 构建 ssh2 连接配置（主机/端口/认证/保活/算法；隧道模式用 sock 代替直连）
function buildConnectionConfig(params: {
	profile: TerminalSftpProfileSnapshot;
	identityFile: string | null;
	password: string;
	agent: string | undefined;
	target: SftpEffectiveTarget;
	sock?: Duplex;
}): Record<string, unknown> {
	const { profile, identityFile, password, agent, target } = params;
	const algorithms = buildAlgorithms(profile.sshAlgorithms);
	const mode = profile.sshAuthMode || 'auto';
	const config: Record<string, unknown> = {
		host: target.host,
		port: target.port,
		username: target.user,
		readyTimeout: profile.sshReadyTimeout && profile.sshReadyTimeout > 0 ? profile.sshReadyTimeout : 20000,
		keepaliveInterval:
			profile.sshKeepAliveInterval && profile.sshKeepAliveInterval > 0 ? profile.sshKeepAliveInterval * 1000 : 0,
		keepaliveCountMax:
			profile.sshKeepAliveCountMax && profile.sshKeepAliveCountMax > 0 ? profile.sshKeepAliveCountMax : 3,
		tryKeyboard: mode === 'keyboardInteractive' || mode === 'auto',
	};
	if (params.sock) {
		config.sock = params.sock;
	}
	if (Object.keys(algorithms).length > 0) {
		config.algorithms = algorithms;
	}
	if ((mode === 'agent' || mode === 'auto') && agent) {
		config.agent = agent;
	}
	if (identityFile) {
		config.privateKey = readFileSync(identityFile, 'utf8');
		if (password) {
			config.passphrase = password;
		}
	}
	if ((mode === 'password' || mode === 'keyboardInteractive' || mode === 'auto') && password) {
		config.password = password;
	}
	return config;
}

// 构建 ssh2 算法配置：仅保留 ssh2 实际支持的算法
function buildAlgorithms(algorithms: TerminalSftpProfileSnapshot['sshAlgorithms']): Record<string, string[]> {
	if (!algorithms) {
		return {};
	}
	const next: Record<string, string[]> = {};
	const cipher = filterSupportedAlgorithmList(algorithms.cipher, SUPPORTED_SFTP_ALGORITHMS.cipher);
	if (cipher.length) {
		next.cipher = cipher;
	}
	const kex = filterSupportedAlgorithmList(algorithms.kex, SUPPORTED_SFTP_ALGORITHMS.kex);
	if (kex.length) {
		next.kex = kex;
	}
	const hmac = filterSupportedAlgorithmList(algorithms.hmac, SUPPORTED_SFTP_ALGORITHMS.hmac);
	if (hmac.length) {
		next.hmac = hmac;
	}
	const serverHostKey = filterSupportedAlgorithmList(algorithms.serverHostKey, SUPPORTED_SFTP_ALGORITHMS.serverHostKey);
	if (serverHostKey.length) {
		next.serverHostKey = serverHostKey;
	}
	const compression = filterSupportedAlgorithmList(algorithms.compression, SUPPORTED_SFTP_ALGORITHMS.compression);
	if (compression.length) {
		next.compress = compression;
	}
	return next;
}

// 过滤出受支持列表内的算法项
function filterSupportedAlgorithmList(source: string[] | undefined, supported: Set<string>): string[] {
	if (!Array.isArray(source) || !source.length) {
		return [];
	}
	return source.filter((item) => typeof item === 'string' && supported.has(item));
}

// 将 ssh2 目录条目映射为统一列表条目
function mapListEntry(parentPath: string, entry: Record<string, unknown>): TerminalSftpListEntry {
	return {
		name: String(entry.name || ''),
		fullPath: joinSshRemotePath(parentPath, String(entry.name || '')),
		type: String(entry.type || '-'),
		size: numericOrZero(entry.size),
		modifyTime: numericOrZero(entry.modifyTime),
		...(typeof entry.mode === 'number' ? { mode: entry.mode } : {}),
		rights: mapRights(entry),
	};
}

// 映射权限信息（user/group/other）
function mapRights(source: Record<string, unknown>): TerminalSftpListEntry['rights'] | undefined {
	const rights = source.rights;
	if (!rights || typeof rights !== 'object') {
		return undefined;
	}
	const record = rights as Record<string, unknown>;
	return {
		user: typeof record.user === 'string' ? record.user : undefined,
		group: typeof record.group === 'string' ? record.group : undefined,
		other: typeof record.other === 'string' ? record.other : undefined,
	};
}

// 由 stat 结果推断类型（目录/链接/FIFO/套接字/设备/普通）
function inferStatType(stats: Record<string, unknown>): string {
	if (stats.isDirectory) {
		return 'd';
	}
	if (stats.isSymbolicLink) {
		return 'l';
	}
	if (stats.isFIFO) {
		return 'p';
	}
	if (stats.isSocket) {
		return 's';
	}
	if (stats.isCharacterDevice) {
		return 'c';
	}
	if (stats.isBlockDevice) {
		return 'b';
	}
	return '-';
}

// 数值兜底：非法值返回 0
function numericOrZero(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// 取远程路径最后一段作为文件名
function basenameRemote(remotePath: string): string {
	if (remotePath === '/') {
		return '/';
	}
	const trimmed = remotePath.replace(/\/+$/, '');
	const segments = trimmed.split('/').filter(Boolean);
	return segments[segments.length - 1] || '/';
}

// 校验本地路径为文件
async function ensureLocalFile(localPath: string): Promise<void> {
	const stats = await fs.stat(localPath);
	if (!stats.isFile()) {
		throw new Error('请选择文件。');
	}
}

// 校验本地路径为目录
async function ensureLocalDirectory(localPath: string): Promise<void> {
	const stats = await fs.stat(localPath);
	if (!stats.isDirectory()) {
		throw new Error('请选择文件夹。');
	}
}

// 安全结束 SFTP 客户端，异常静默
async function safeEnd(client: SftpClient): Promise<void> {
	try {
		await client.end();
	} catch {
		/* ignore */
	}
}

// 判断错误信息是否为认证失败
function isAuthenticationError(message: string): boolean {
	return /auth|authentication|configured authentication methods failed|permission denied/i.test(message);
}

// 构建认证提示文本
function buildAuthPromptText(kind: 'password' | 'passphrase', profile: TerminalSftpProfileSnapshot): string {
	const target = `${profile.sshUser}@${profile.sshHost}`;
	return kind === 'passphrase' ? `Passphrase for ${target}` : `Password for ${target}`;
}
