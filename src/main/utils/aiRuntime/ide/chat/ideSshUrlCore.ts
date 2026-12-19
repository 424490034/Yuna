/**
 * ssh:// 协议 handler：远程 SSH 主机文本文件/目录读取（read/search 目标）+ 文件写。
 *
 * URL 形态：ssh://[user@]host[:1-65535]/<绝对路径>
 * - 裸 ssh://（无 host）→ 已配置 Profile 索引（markdown 链接 + 连接事实描述）
 * - `/~/` 与 `/~` → 远端账号 HOME 展开；`/~user` 具名用户路径显式拒绝
 * - 目录 → 单层列表（isDirectory 标记使 search 拒绝 grep 列表文本；readDirectory 结构化遍历）
 * - 文件 → UTF-8 文本（≤1MiB；二进制/非 UTF-8 与特殊文件显式拒绝）
 *
 * 宿主体系：复用终端 Profile（与终端面板 SFTP 同口径）；连接经连接管理器按 Profile 复用
 * （空闲超时/失败重连/中止联动/进程退出清理），远端操作全程消费 AbortSignal。
 *
 * 安全收窄（既定策略）：未配置 Profile 的任意 OpenSSH 目的地不放开，
 * authority 不接受 user/port 覆盖 —— 仅允许用户显式配置的目标。
 * authority 严格校验（路径/端口/用户/百分号全套守卫）。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

import { contentTypeForPath } from './ideUrlFsResourceCore';
import {
	listTerminalToolProfiles,
	resolveSftpProfileSnapshot,
	type TerminalToolProfileSummary,
} from '../terminal/terminalProfileStore';
import {
	chmodTerminalSftpPath,
	deleteTerminalSftpPath,
	downloadTerminalSftpFile,
	listTerminalSftpDirectory,
	renameTerminalSftpPath,
	statTerminalSftpPath,
	uploadTerminalSftpFile,
	type TerminalSftpProfileSnapshot,
} from '../terminal/terminalSftpService';
import {
	isSshUrlConnectionLevelError,
	resolveSshUrlHomeDirectory,
	throwIfAborted,
	withSshUrlConnection,
} from './ideSshUrlConnectionCore';
import { resolveSshHomeRelativePath } from '../ssh/sshRemotePathCore';
import {
	buildRemoteSearchCommand,
	buildSshRemoteFileUrl,
	parseRemoteFindOutput,
	parseRemoteGrepOutput,
	type SshRemoteExecTarget,
} from '../ssh/sshExecCore';
import { runSshRemoteCommand } from '../ssh/sshRemoteExecService';
import {
	buildRemoteWriteTempPath,
	evaluateRemoteWritePrecheck,
	remoteWriteVersionKey,
	type RemoteFileVersion,
} from '../ssh/remoteWriteGuardCore';
import { SSH_PROMPT_DOC, SSH_REFERENCE_DOC } from './ideUrlPromptDocs';
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlCompletion,
	UrlDirectoryEntry,
	UrlDirectoryFileType,
	UrlRemoteSearchQuery,
	UrlRemoteSearchResult,
	WriteContext,
} from './ideUrlRouterTypes';

/** 远端文本内联上限（与 local:// 同口径） */
const SSH_TEXT_MAX_BYTES = 1024 * 1024;

/** 读时远端文件版本缓存（Profile + 远端路径 → mtime/size；写前冲突校验基准） */
const remoteReadVersions = new Map<string, RemoteFileVersion>();

/** 读时版本缓存上限（超出按插入顺序淘汰最旧项，防长会话无界增长） */
const REMOTE_READ_VERSION_MAX = 4096;

/** 记录读时版本（刷新插入顺序并封顶） */
function rememberRemoteReadVersion(key: string, version: RemoteFileVersion): void {
	remoteReadVersions.delete(key);
	if (remoteReadVersions.size >= REMOTE_READ_VERSION_MAX) {
		const oldest = remoteReadVersions.keys().next();
		if (!oldest.done) {
			remoteReadVersions.delete(oldest.value);
		}
	}
	remoteReadVersions.set(key, version);
}

/** 复用键（Profile id 优先，退化为目标三元组） */
function profileKey(snapshot: TerminalSftpProfileSnapshot): string {
	return snapshot.id || `${snapshot.sshUser}@${snapshot.sshHost}:${snapshot.sshPort}`;
}

/** Profile 快照 → 远端一次性执行目标 */
function toRemoteExecTarget(snapshot: TerminalSftpProfileSnapshot): SshRemoteExecTarget {
	return {
		sshHost: snapshot.sshHost,
		sshPort: snapshot.sshPort,
		sshUser: snapshot.sshUser,
		sshIdentityFile: snapshot.sshIdentityFile,
		sshIdentityFiles: snapshot.sshIdentityFiles,
		sshProxyCommand: snapshot.sshProxyCommand,
		sshJumpHost: snapshot.sshJumpHost,
		sshReadyTimeout: snapshot.sshReadyTimeout,
		sshKeepAliveInterval: snapshot.sshKeepAliveInterval,
		sshKeepAliveCountMax: snapshot.sshKeepAliveCountMax,
	};
}

/**
 * 测试用：清空远端读时版本缓存。
 */
export function resetRemoteWriteBaselinesForTests(): void {
	remoteReadVersions.clear();
}

/** 远端命令超时判定（按错误名判定，避免跨模块类身份差异） */
function isRemoteExecTimeoutError(error: unknown): boolean {
	return error instanceof Error && error.name === 'SshRemoteTimeoutError';
}

/** 完整 UTF-8 文本解码（NUL 或非法字节 → null） */
function decodeUtf8Text(bytes: Uint8Array): string | null {
	if (bytes.includes(0)) return null;
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return null;
	}
}

/** 宽松解码（失败返回原串；authority 校验用） */
function decodeOr(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

/**
 * 远端绝对路径提取（rawPathname 保真 `..`/`//` 与百分号转义）。
 * `?`/`#` 是 URL 分隔符会被解析器剥离 → 显式拒绝（字面量需 %3F/%23 编码）。
 *
 * `/~` 与 `/~/...` 按字面命中才展开为远端 HOME（先判字面再解码，
 * 防 `/%7E/` 这类百分号编码的绝对路径被误展开）；`/~user` 具名用户拒绝。
 * @param url 已解析 URL
 * @param resolveHome 远端 HOME 解析（仅 `/~/` 命中时调用，惰性零成本）
 * @returns 解码后的远端绝对路径
 */
async function remotePathFromUrl(url: InternalUrl, resolveHome: () => Promise<string>): Promise<string> {
	if (url.search) {
		throw new Error(
			`ssh:// does not support URL query strings; percent-encode a literal '?' as %3F in the path: ${url.href}`,
		);
	}
	if (url.hash) {
		throw new Error(
			`ssh:// does not support URL fragments; percent-encode a literal '#' as %23 in the path: ${url.href}`,
		);
	}
	const raw = url.rawPathname ?? url.pathname;
	// info 仅字面 `/~` 与 `/~/` 开头才走 HOME 展开（解码前判定）
	const homeRelative = raw === '/~' || raw.startsWith('/~/');
	let decoded: string;
	try {
		decoded = decodeURIComponent(raw);
	} catch {
		throw new Error(`Invalid URL encoding in ssh:// path: ${url.href}`);
	}
	if (!decoded) {
		throw new Error(
			'ssh:// requires an absolute path, e.g. ssh://host/etc/hosts or ssh://host/ for the root directory',
		);
	}
	if (homeRelative) {
		const resolved = resolveSshHomeRelativePath(await resolveHome(), decoded.slice(2));
		if (!resolved.ok) {
			throw new Error(
				`ssh://: ${url.href} escapes the remote HOME; /~/ paths must stay inside the connected account's HOME`
			);
		}
		return resolved.path;
	}
	if (raw.startsWith('/~') && !decoded.startsWith('/~/')) {
		throw new Error("ssh://: named-user /~user paths are unsupported; use /~/ for the connected account's HOME");
	}
	return decoded;
}

/** Profile 一行地址（`user@host:port`） */
function profileAddress(profile: { target: string; name: string }): string {
	return profile.target || profile.name;
}

/**
 * 索引行的一行描述：宿主 Profile 模型没有自由文本描述字段，
 * 由连接事实派生（默认连接/认证方式/预置远端命令），供模型预判可用性。
 * @param profile SSH Profile 摘要
 * @returns 括号描述（无信息时空串）
 */
function profileDescription(profile: TerminalToolProfileSummary): string {
	const parts: string[] = [];
	if (profile.defaultProfile) {
		parts.push('默认连接');
	}
	if (profile.authMode === 'password') {
		parts.push(profile.hasStoredPassword ? '密码认证（已存密码）' : '密码认证（需交互输入）');
	} else if (profile.authMode === 'keyboardInteractive') {
		parts.push('键盘交互认证');
	} else if (profile.authMode === 'publicKey') {
		parts.push('公钥认证');
	} else if (profile.authMode === 'agent') {
		parts.push('SSH agent 认证');
	}
	if (profile.hasRemoteCommand) {
		parts.push('预置远端命令');
	}
	return parts.length > 0 ? ` (${parts.join('；')})` : '';
}

/** 渲染已配置 Profile 索引（markdown 链接 + 地址 + 连接事实描述） */
function renderHostIndex(profiles: readonly TerminalToolProfileSummary[]): string {
	if (profiles.length === 0) {
		return '# SSH hosts\n\n尚无已配置的 SSH Profile。请在终端面板添加 SSH 连接后再使用 ssh://。\n';
	}
	const lines = profiles.map((profile) => {
		const addr = profileAddress(profile);
		const suffix = addr === profile.name ? '' : ` — \`${addr}\``;
		return `- [${profile.name}](ssh://${encodeURIComponent(profile.name)}/)${suffix}${profileDescription(profile)}`;
	});
	return `# SSH hosts\n\n${profiles.length} configured host${profiles.length === 1 ? '' : 's'}:\n\n${lines.join('\n')}\n`;
}

/**
 * authority 严格校验：
 * malformed authority（非法/越界端口、坏 IPv6）、坏百分号、密码、port 0、
 * 空端口、空用户、残留标记。
 * @param url 已解析 URL
 */
function validateAuthority(url: InternalUrl): void {
	// info WHATWG 无法解析（非法/越界端口、坏 IPv6 字面量）→ 拒绝（防被宽松正则误读为默认端口）
	try {
		new URL(url.href);
	} catch {
		throw new Error(`ssh://: invalid host or port in "${url.href}"; use ssh://host[:1-65535]/<absolute-path>`);
	}
	const bareHost = url.hostname;
	const rawAuthority = url.rawHost || bareHost;
	if (!bareHost && !rawAuthority) {
		throw new Error('ssh:// requires a host: ssh://<host>/<absolute-path>');
	}
	// info 坏百分号（decodeOr 宽容，需显式拒绝）
	for (const part of [url.username, bareHost]) {
		if (part.includes('%')) {
			try {
				decodeURIComponent(part);
			} catch {
				throw new Error(`ssh://: invalid percent-escape in authority "${url.href}"`);
			}
		}
	}
	// info 密码不支持（key/agent 认证）
	if (url.password) {
		throw new Error(
			"ssh://: password authentication is not supported; ssh:// uses key/agent auth — drop the ':<password>' from the URL",
		);
	}
	const port = url.port ? Number(url.port) : undefined;
	if (port === 0) {
		throw new Error('ssh://: port 0 is not a valid SSH port; use ssh://host:<1-65535>/<path> or omit the port');
	}
	// info 空端口（rawHost 保留尾冒号）
	if (port === undefined && url.rawHost === `${url.username ? `${decodeOr(url.username)}@` : ''}${decodeOr(bareHost)}:`) {
		throw new Error(`ssh://: empty port in "${url.href}"; use ssh://host:<1-65535>/<path> or drop the colon`);
	}
	// info 空用户（字面 @ 前缀）
	if (url.username === '' && url.rawHost === `@${decodeOr(bareHost)}${port !== undefined ? `:${port}` : ''}`) {
		throw new Error(`ssh://: empty username in "${url.href}"; drop the leading '@' or provide a username before it`);
	}
	// info 残留/空 userinfo 标记兜底（空密码等）
	const canonicalAuthority = `${url.username ? `${decodeOr(url.username)}@` : ''}${decodeOr(bareHost)}${port !== undefined ? `:${port}` : ''}`;
	if (url.rawHost !== canonicalAuthority) {
		throw new Error(
			`ssh://: unsupported or malformed authority in "${url.href}"; use ssh://[user@]host[:1-65535]/<absolute-path>`,
		);
	}
}

/** ssh 命令行是否可用（PATH 探测；不可用时文档面不广告） */
function isSshAvailable(): boolean {
	try {
		execFileSync(process.platform === 'win32' ? 'where' : 'which', ['ssh'], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
}

/** Profile 解析结果（按名寻址的展示名 + SFTP 连接快照） */
type ResolvedSshProfile = {
	// info 报错/文案用展示名（authority 解码后按名寻址）
	name: string;
	// info SFTP 连接快照
	snapshot: NonNullable<Awaited<ReturnType<typeof resolveSftpProfileSnapshot>>>;
};

/** SFTP 类型字符 → 结构化目录条目类型（未知一律按普通文件） */
function mapDirectoryEntryType(type: string): UrlDirectoryFileType {
	switch (type) {
		case 'd':
			return 'dir';
		case 'l':
			return 'symlink';
		case 'p':
			return 'fifo';
		case 's':
			return 'socket';
		case 'c':
			return 'char';
		case 'b':
			return 'block';
		default:
			return 'file';
	}
}

/**
 * ssh:// 协议 handler。
 */
export class IdeSshUrlHandler implements ProtocolHandler {
	readonly scheme = 'ssh';
	readonly spec: SchemeSpec = {
		backing: 'remote',
		selectors: 'lines',
		// info authority 尾部 :N 是端口而非读选择器（ssh://host:2222/path）
		portAuthority: true,
		// info 远端文件可变（写能力在下方 write）
		immutable: false,
		readTier: 'exec',
		// info 传输类 scheme：外部命令参数（git clone ssh://…）按字面量交给真实命令
		shellRewrite: false,
		write: { via: 'handler', payload: 'text', scope: 'workspace', tier: () => 'exec' },
	};

	/** 文档面：仅当 ssh 客户端在 PATH（不可用时该 scheme 不广告） */
	promptDoc(): string | undefined {
		return isSshAvailable() ? SSH_PROMPT_DOC : undefined;
	}

	/** 长尾语法：HOME 展开、百分号编码与读取上限（按需文档 help://read/urls） */
	promptReference(): string | undefined {
		return isSshAvailable() ? SSH_REFERENCE_DOC : undefined;
	}

	/**
	 * 解析远端资源：裸 URL 给 Profile 索引；目录给列表；文件给 UTF-8 文本。
	 * 远端操作全程经连接管理器复用连接并消费 AbortSignal。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		// info 裸 ssh://（或 ssh:///）：给已配置 Profile 索引；带路径但无 host 属畸形
		if (!(url.rawHost || url.hostname)) {
			const rawPath = url.rawPathname ?? url.pathname;
			if (rawPath && rawPath !== '/') {
				throw new Error(
					`ssh:// requires a host before the path: ssh://<host>${rawPath} (host-less ssh://${rawPath} is not valid)`,
				);
			}
			const profiles = (await listTerminalToolProfiles()).filter((item) => item.kind === 'ssh');
			const content = renderHostIndex(profiles);
			return {
				url: url.href,
				content,
				contentType: 'text/markdown',
				size: Buffer.byteLength(content, 'utf-8'),
				immutable: true,
			};
		}

		const { target, remotePath } = await this.#resolveTargetAndPath(url, context?.signal);
		return withSshUrlConnection({
			snapshot: target.snapshot,
			displayName: target.name,
			signal: context?.signal,
			run: async (connectionId) => {
				// info 先分类：目录列表；特殊文件（FIFO/socket/device）拒绝；常规文件读取
				let stat: Awaited<ReturnType<typeof statTerminalSftpPath>> | undefined;
				try {
					throwIfAborted(context?.signal);
					stat = await statTerminalSftpPath(connectionId, remotePath);
				} catch {
					// info 中止错误透出；stat 失败（远端无此路径/连接问题）交由下方读取给出更清晰错误
					throwIfAborted(context?.signal);
				}
				if (stat && stat.type === 'd') {
					// info search/find 传 skipDirectoryListing 避免拉全量远端 ls 后丢弃
					const content = context?.skipDirectoryListing
						? ''
						: (await listTerminalSftpDirectory(connectionId, remotePath))
								.map((entry) => `${entry.name}${entry.type === 'd' ? '/' : ''}`)
								.join('\n') || '(empty directory)';
					return {
						url: url.href,
						content,
						contentType: 'text/plain',
						size: Buffer.byteLength(content, 'utf-8'),
						immutable: true,
						isDirectory: true,
					};
				}
				// info type 缺失视为常规文件（宿主 stat 仅区分 d/l/-；显式非文件类型才拒绝）
				if (stat && stat.type && stat.type !== '-' && stat.type !== 'l') {
					throw new Error(
						`ssh://: ${remotePath} is not a regular file (FIFO, socket, or device); ssh:// reads UTF-8 text files only — use bash with a remote SSH command for special files`,
					);
				}
				// info 超限先于下载拒绝（stat 命中即拒，省一次整文件传输）
				if (stat && stat.size > SSH_TEXT_MAX_BYTES) {
					throw new Error(
						`ssh://: ${remotePath} exceeds the 1 MiB limit; ssh:// supports text files up to 1 MiB — use an sshfs mount for larger files`,
					);
				}
				// info 文件：下载到临时文件读字节（UTF-8 严格校验）后清理
				throwIfAborted(context?.signal);
				const tempPath = path.join(os.tmpdir(), `yuna-ssh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
				try {
					await downloadTerminalSftpFile(connectionId, remotePath, tempPath);
					throwIfAborted(context?.signal);
					const bytes = await fs.readFile(tempPath);
					// info 非常规文件路径（stat 缺失）也按同一 1MiB 上限收口
					if (bytes.length > SSH_TEXT_MAX_BYTES) {
						throw new Error(
							`ssh://: ${remotePath} exceeds the 1 MiB limit; ssh:// supports text files up to 1 MiB — use an sshfs mount for larger files`,
						);
					}
					const content = decodeUtf8Text(bytes);
					if (content === null) {
						throw new Error(
							`ssh://: ${remotePath} is a binary or non-UTF-8 file; ssh:// supports UTF-8 text only — use bash with a remote SSH command or an sshfs mount`,
						);
					}
					// info 读成功即记录版本基准：后续写入据此识别外部修改（mtime/size 冲突）
					if (stat && (!stat.type || stat.type === '-')) {
						rememberRemoteReadVersion(remoteWriteVersionKey(profileKey(target.snapshot), remotePath), {
							mtimeMs: stat.modifyTime,
							size: stat.size,
						});
					}
					// info 无 sourcePath：保持 search 在虚拟资源路径（不落临时路径）
					return {
						url: url.href,
						content,
						contentType: contentTypeForPath(remotePath),
						size: bytes.length,
					};
				} finally {
					await fs.rm(tempPath, { force: true }).catch(() => undefined);
				}
			},
		});
	}

	/**
	 * 写远端文件（payload=text；经临时文件上传；连接复用并消费中止信号）。
	 * @param url 已解析 URL
	 * @param content 写入内容
	 * @param context 写上下文（signal 消费）
	 */
	async write(url: InternalUrl, content: string, context?: WriteContext): Promise<void> {
		const { target, remotePath } = await this.#resolveTargetAndPath(url, context?.signal);
		// info 先落本地临时文件：中止检查前置，避免已取消轮次仍发起上传
		throwIfAborted(context?.signal);
		const versionKey = remoteWriteVersionKey(profileKey(target.snapshot), remotePath);
		const baseline = remoteReadVersions.get(versionKey);
		const tempPath = path.join(os.tmpdir(), `yuna-ssh-w-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
		const remoteTempPath = buildRemoteWriteTempPath(remotePath, `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
		try {
			await fs.writeFile(tempPath, content, 'utf8');
			await withSshUrlConnection({
				snapshot: target.snapshot,
				displayName: target.name,
				signal: context?.signal,
				run: async (connectionId) => {
					throwIfAborted(context?.signal);
					// info 写前预检：目录/符号链接/特殊文件拒绝；有读时基准则比对 mtime/size
					let current: Awaited<ReturnType<typeof statTerminalSftpPath>> | undefined;
					let exists = false;
					try {
						current = await statTerminalSftpPath(connectionId, remotePath);
						exists = true;
					} catch (error) {
						throwIfAborted(context?.signal);
						// info 连接级错误交给复用层重连；仅「远端无此路径」按新建处理
						if (error instanceof Error && isSshUrlConnectionLevelError(error.message)) {
							throw error;
						}
					}
					const precheck = evaluateRemoteWritePrecheck({
						targetPath: remotePath,
						baseline,
						exists,
						current: current ? { mtimeMs: current.modifyTime, size: current.size } : undefined,
						currentType: current?.type,
					});
					if (!precheck.ok) {
						throw new Error(precheck.message);
					}
					// info 同目录临时文件上传 → 保留原权限 → 原子 rename 覆盖
					let tempUploaded = false;
					try {
						await uploadTerminalSftpFile(connectionId, tempPath, remoteTempPath);
						tempUploaded = true;
						if (current && typeof current.mode === 'number') {
							await chmodTerminalSftpPath(connectionId, remoteTempPath, current.mode);
						}
						throwIfAborted(context?.signal);
						await renameTerminalSftpPath(connectionId, remoteTempPath, remotePath);
						tempUploaded = false;
					} finally {
						if (tempUploaded) {
							await deleteTerminalSftpPath(connectionId, remoteTempPath, false).catch(() => undefined);
						}
					}
					// info 写入完成：清除读时基准，后续写入以新一次读取为准（避免自冲突）
					remoteReadVersions.delete(versionKey);
				},
			});
		} finally {
			await fs.rm(tempPath, { force: true }).catch(() => undefined);
		}
	}

	/**
	 * 远端搜索单条 exec：grep 优先 rg、无 rg 回退 grep；glob 用一次 find 列文件。
	 * 搜索命令在远端执行，避免逐目录 SFTP 往返；中止/超时只终止本次 exec。
	 * @param url 已解析 URL
	 * @param query 搜索查询（类型 + 正则/通配 + 大小写）
	 * @param context 调用方上下文
	 * @returns 命中结果；远端不可非交互执行时 null（调用方回退 enumerate）
	 */
	async searchRemote(
		url: InternalUrl,
		query: UrlRemoteSearchQuery,
		context?: ResolveContext,
	): Promise<UrlRemoteSearchResult | null> {
		const { target, remotePath } = await this.#resolveTargetAndPath(url, context?.signal);
		const command = buildRemoteSearchCommand({
			kind: query.kind,
			pattern: query.pattern,
			remotePath,
			caseSensitive: query.caseSensitive,
		});
		let result: Awaited<ReturnType<typeof runSshRemoteCommand>>;
		try {
			result = await runSshRemoteCommand({
				target: toRemoteExecTarget(target.snapshot),
				command,
				signal: context?.signal,
			});
		} catch (error) {
			if (context?.signal?.aborted || isRemoteExecTimeoutError(error)) {
				throw error;
			}
			// info 非交互 exec 不可用（密码认证被 BatchMode 拒绝等）→ 回退 enumerate
			return null;
		}
		// info rg/grep 退出码 0=有命中、1=无命中、>1=错误；认证类错误回退 enumerate，其余如实抛出
		if (result.code !== null && result.code > 1) {
			if (/permission denied|authentication|batchmode|no such file|not found/i.test(result.stderr)) {
				return null;
			}
			throw new Error(`ssh://: remote search failed: ${result.stderr.trim() || `exit ${result.code}`}`);
		}
		if (query.kind === 'glob') {
			const files = parseRemoteFindOutput(result.stdout);
			return {
				hits: files.map((file) => ({ url: buildSshRemoteFileUrl(target.name, file), content: '' })),
				scanned: files.length,
				truncated: result.truncated,
			};
		}
		const byFile = new Map<string, string[]>();
		for (const match of parseRemoteGrepOutput(result.stdout)) {
			const lines = byFile.get(match.path) ?? [];
			lines.push(`${match.line}:${match.text}`);
			byFile.set(match.path, lines);
		}
		const hits = [...byFile.entries()].map(([file, lines]) => ({
			url: buildSshRemoteFileUrl(target.name, file),
			content: lines.join('\n'),
		}));
		return { hits, scanned: hits.length, truncated: result.truncated };
	}

	/**
	 * 远端叶子枚举（grep/glob 的目录作用域）：单次 `find` 列出文件。
	 * 内容留空（glob 只匹配路径）；内容检索走 searchRemote 的远端 rg。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 叶子清单
	 */
	async enumerate(url: InternalUrl, context?: ResolveContext): Promise<Array<{ url: string; content: string }>> {
		const { target, remotePath } = await this.#resolveTargetAndPath(url, context?.signal);
		const command = buildRemoteSearchCommand({ kind: 'glob', pattern: '', remotePath });
		let files: string[] = [];
		try {
			const result = await runSshRemoteCommand({
				target: toRemoteExecTarget(target.snapshot),
				command,
				signal: context?.signal,
			});
			if (result.code !== null && result.code > 1) {
				throw new Error(result.stderr.trim() || `exit ${result.code}`);
			}
			files = parseRemoteFindOutput(result.stdout);
		} catch (error) {
			if (context?.signal?.aborted || isRemoteExecTimeoutError(error)) {
				throw error;
			}
			// info exec 不可用时的单文件回退：直接经 SFTP 读取；目录无法枚举则如实报错
			const resource = await this.resolve(url, { ...context, skipDirectoryListing: true });
			if (resource.isDirectory) {
				throw new Error(
					'ssh://: remote directory search needs non-interactive SSH (BatchMode); configure key/agent auth or pass a single file path',
				);
			}
			return [{ url: resource.url, content: resource.content }];
		}
		// info 单文件作用域：exe 可列出但内容为空会让内容检索失效，直接经 SFTP 取内容
		if (files.length === 1 && files[0] === remotePath) {
			const resource = await this.resolve(url, context);
			if (!resource.isDirectory) {
				return [{ url: resource.url, content: resource.content }];
			}
		}
		return files.map((file) => ({
			url: buildSshRemoteFileUrl(target.name, file),
			content: '',
		}));
	}

	/**
	 * 结构化目录遍历（readDirectory 钩子）：返回远端目录的即时子条目，
	 * 名字为原始 basename、类型为结构化枚举，供 URL 文件系统原生遍历（不渲染列表文本）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 子条目列表
	 */
	async readDirectory(url: InternalUrl, context?: ResolveContext): Promise<UrlDirectoryEntry[]> {
		const { target, remotePath } = await this.#resolveTargetAndPath(url, context?.signal);
		return withSshUrlConnection({
			snapshot: target.snapshot,
			displayName: target.name,
			signal: context?.signal,
			run: async (connectionId) => {
				throwIfAborted(context?.signal);
				const entries = await listTerminalSftpDirectory(connectionId, remotePath);
				return entries.map((entry) => ({ name: entry.name, fileType: mapDirectoryEntryType(entry.type) }));
			},
		});
	}

	/**
	 * authority → Profile + 远端绝对路径的统一解析入口（含 `/~/` HOME 展开）。
	 * @param url 已解析 URL
	 * @param signal 调用方中止信号
	 * @returns Profile 与远端绝对路径
	 */
	async #resolveTargetAndPath(
		url: InternalUrl,
		signal?: AbortSignal,
	): Promise<{ target: ResolvedSshProfile; remotePath: string }> {
		validateAuthority(url);
		const target = await this.#resolveProfile(url);
		const remotePath = await remotePathFromUrl(url, () =>
			resolveSshUrlHomeDirectory({ snapshot: target.snapshot, displayName: target.name, signal }),
		);
		return { target, remotePath };
	}

	/**
	 * Profile 名补全候选（value 编码；仅 ssh 类型）。
	 * @param _query 未用查询
	 * @param _context 未用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, _context?: ResolveContext): Promise<UrlCompletion[]> {
		const profiles = (await listTerminalToolProfiles()).filter((item) => item.kind === 'ssh');
		return profiles.map((item) => ({
			value: encodeURIComponent(item.name),
			label: item.name,
			description: item.target || item.name,
		}));
	}

	/**
	 * 解析 URL authority 为已配置 Profile（未知 Profile 报错列可用）。
	 *
	 * 安全收窄为既定策略（保持不放宽）：不支持对配置别名附加 user/port 覆盖，
	 * 也不放开未配置的 OpenSSH 目的地 —— ssh:// 仅按名寻址显式配置的 Profile；
	 * 报错文案给引导式出路：说明不可用的同时给出替代路径（终端面板配置 / shell 命令）。
	 * @param url 已解析 URL
	 * @returns Profile 名与 SFTP 快照
	 */
	async #resolveProfile(url: InternalUrl): Promise<ResolvedSshProfile> {
		const bareHost = url.hostname;
		const rawAuthority = url.rawHost || bareHost;
		// info 安全收窄：配置别名不接受 user/port 覆盖（Profile 体系按名寻址）
		if (url.username || url.port) {
			throw new Error(
				`ssh://: user/port overrides are not allowed; use the configured profile name (ssh://<profile>/<path>) — ssh:// only addresses explicitly configured profiles, so take an ad-hoc destination to a shell command instead (ssh -p <port> <user>@<host>)`,
			);
		}
		// info 匹配：解码后的完整 authority 优先（含百分号编码别名），再退回 hostname
		const matched = (await resolveSftpProfileSnapshot(rawAuthority)) ?? (await resolveSftpProfileSnapshot(bareHost));
		if (!matched) {
			const names = (await listTerminalToolProfiles())
				.filter((item) => item.kind === 'ssh')
				.map((item) => item.name)
				.join(', ');
			// info 安全收窄：未知目标不回退到任意 OpenSSH 目的地，只给配置与 shell 两条出路
			throw new Error(
				`Unknown SSH profile: ${decodeOr(rawAuthority)}\nAvailable SSH profiles: ${names || '（无）'}\nssh:// only addresses explicitly configured profiles — add this target in the terminal panel, or use a shell command (ssh ${decodeOr(rawAuthority)}) for ad-hoc destinations.`,
			);
		}
		return { name: decodeOr(rawAuthority), snapshot: matched };
	}
}
