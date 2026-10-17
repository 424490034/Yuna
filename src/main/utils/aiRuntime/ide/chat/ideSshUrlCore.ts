/**
 * ssh:// 协议 handler：远程 SSH 主机文本文件/目录读取（read/search 目标）+ 文件写。
 *
 * URL 形态：ssh://[user@]host[:1-65535]/<绝对路径>
 * - 裸 ssh://（无 host）→ 已配置 Profile 索引（markdown 链接）
 * - 目录 → 单层列表（isDirectory 标记使 search 拒绝 grep 列表文本）
 * - 文件 → UTF-8 文本（≤1MiB；二进制/非 UTF-8 与特殊文件显式拒绝）
 *
 * 宿主体系：复用终端 Profile（与终端面板 SFTP 同源）；未配置 Profile 的
 * 任意 OpenSSH 目的地不放开（安全收紧：仅允许用户显式配置的目标）。
 * 连接按需建立、用后释放；authority 严格校验（路径/端口/用户/百分号全套守卫）。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

import { contentTypeForPath } from './ideUrlFsResourceCore';
import { listTerminalToolProfiles, resolveSftpProfileSnapshot } from '../terminal/terminalProfileStore';
import {
	closeTerminalSftpConnection,
	downloadTerminalSftpFile,
	listTerminalSftpDirectory,
	openTerminalSftpConnection,
	statTerminalSftpPath,
	uploadTerminalSftpFile,
} from '../terminal/terminalSftpService';
import { SSH_PROMPT_DOC } from './ideUrlPromptDocs';
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlCompletion,
	WriteContext,
} from './ideUrlRouterTypes';

/** 远端文本内联上限（与 local:// 同口径） */
const SSH_TEXT_MAX_BYTES = 1024 * 1024;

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
 * @param url 已解析 URL
 * @returns 解码后的远端路径
 */
function remotePathFromUrl(url: InternalUrl): string {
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
	return decoded;
}

/** Profile 一行地址（`user@host:port`） */
function profileAddress(profile: { target: string; name: string }): string {
	return profile.target || profile.name;
}

/** 渲染已配置 Profile 索引（markdown 链接） */
function renderHostIndex(profiles: ReadonlyArray<{ name: string; target: string }>): string {
	if (profiles.length === 0) {
		return '# SSH hosts\n\n尚无已配置的 SSH Profile。请在终端面板添加 SSH 连接后再使用 ssh://。\n';
	}
	const lines = profiles.map((profile) => {
		const addr = profileAddress(profile);
		const suffix = addr === profile.name ? '' : ` — \`${addr}\``;
		return `- [${profile.name}](ssh://${encodeURIComponent(profile.name)}/)${suffix}`;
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
		write: { via: 'handler', payload: 'text', scope: 'workspace', tier: () => 'exec' },
	};

	/** 文档面：仅当 ssh 客户端在 PATH（不可用时该 scheme 不广告） */
	promptDoc(): string | undefined {
		return isSshAvailable() ? SSH_PROMPT_DOC : undefined;
	}

	/**
	 * 解析远端资源：裸 URL 给 Profile 索引；目录给列表；文件给 UTF-8 文本。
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
			const content = renderHostIndex(profiles.map((item) => ({ name: item.name, target: item.target })));
			return {
				url: url.href,
				content,
				contentType: 'text/markdown',
				size: Buffer.byteLength(content, 'utf-8'),
				immutable: true,
			};
		}

		validateAuthority(url);
		const remotePath = remotePathFromUrl(url);
		const target = await this.#resolveProfile(url);
		const opened = await openTerminalSftpConnection(target.snapshot);
		if (!opened.ok) {
			const authHint = opened.authRequired ? `（需要${opened.authRequired.kind === 'password' ? '密码' : '私钥口令'}交互认证）` : '';
			throw new Error(`SSH connect failed for ${target.name}${authHint}: ${opened.error}`);
		}
		try {
			// info 先分类：目录列表；特殊文件（FIFO/socket/device）拒绝；常规文件读取
			let stat: Awaited<ReturnType<typeof statTerminalSftpPath>> | undefined;
			try {
				stat = await statTerminalSftpPath(opened.connectionId, remotePath);
			} catch {
				// info stat 失败交由读取给出更清晰的远端错误
			}
			if (stat && stat.type === 'd') {
				// info search/find 传 skipDirectoryListing 避免拉全量远端 ls 后丢弃
				const content = context?.skipDirectoryListing
					? ''
					: (await listTerminalSftpDirectory(opened.connectionId, remotePath))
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
			if (stat && stat.size > SSH_TEXT_MAX_BYTES) {
				throw new Error(
					`ssh://: ${remotePath} exceeds the 1 MiB limit; ssh:// supports text files up to 1 MiB — use an sshfs mount for larger files`,
				);
			}
			// info 文件：下载到临时文件读字节（UTF-8 严格校验）后清理
			const tempPath = path.join(os.tmpdir(), `yuna-ssh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
			try {
				await downloadTerminalSftpFile(opened.connectionId, remotePath, tempPath);
				const bytes = await fs.readFile(tempPath);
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
		} finally {
			await closeTerminalSftpConnection(opened.connectionId).catch(() => undefined);
		}
	}

	/**
	 * 写远端文件（payload=text；经临时文件上传后清理）。
	 * @param url 已解析 URL
	 * @param content 写入内容
	 * @param context 写上下文
	 */
	async write(url: InternalUrl, content: string, _context?: WriteContext): Promise<void> {
		validateAuthority(url);
		const remotePath = remotePathFromUrl(url);
		const target = await this.#resolveProfile(url);
		const opened = await openTerminalSftpConnection(target.snapshot);
		if (!opened.ok) {
			throw new Error(`SSH connect failed for ${target.name}: ${opened.error}`);
		}
		const tempPath = path.join(os.tmpdir(), `yuna-ssh-w-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
		try {
			await fs.writeFile(tempPath, content, 'utf8');
			await uploadTerminalSftpFile(opened.connectionId, tempPath, remotePath);
		} finally {
			await fs.rm(tempPath, { force: true }).catch(() => undefined);
			await closeTerminalSftpConnection(opened.connectionId).catch(() => undefined);
		}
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
	 * 不支持对配置别名附加 user/port 覆盖（Profile 体系按名寻址）。
	 * @param url 已解析 URL
	 * @returns Profile 名与 SFTP 快照
	 */
	async #resolveProfile(url: InternalUrl): Promise<{
		name: string;
		snapshot: NonNullable<Awaited<ReturnType<typeof resolveSftpProfileSnapshot>>>;
	}> {
		const bareHost = url.hostname;
		const rawAuthority = url.rawHost || bareHost;
		// info 配置别名不接受 user/port 覆盖（与上游同规则）
		if (url.username || url.port) {
			throw new Error(
				`ssh://: user/port overrides are not allowed; use the configured profile name (ssh://<profile>/<path>)`,
			);
		}
		// info 匹配：解码后的完整 authority 优先（含百分号编码别名），再退回 hostname
		const matched = (await resolveSftpProfileSnapshot(rawAuthority)) ?? (await resolveSftpProfileSnapshot(bareHost));
		if (!matched) {
			const names = (await listTerminalToolProfiles())
				.filter((item) => item.kind === 'ssh')
				.map((item) => item.name)
				.join(', ');
			throw new Error(
				`Unknown SSH profile: ${decodeOr(rawAuthority)}\nAvailable SSH profiles: ${names || '（无）'}\n（ssh:// 仅允许已配置的 Profile 目标）`,
			);
		}
		return { name: decodeOr(rawAuthority), snapshot: matched };
	}
}
