/**
 * ssh:// 协议 handler：远程 SSH 主机文件读取（read/search 目标）。
 *
 * URL 形态：ssh://<profile>/<远程路径>
 * - profile：终端 Profile 名称 / id / host 片段（与终端面板 SFTP 同源 profile 体系）
 * - 路径：远程绝对路径；目录给列表，文件给内容
 *
 * backing=remote：内容在远端、不可本地 locate（渲染层不做超链接）。
 * 连接按需建立、用后释放（防连接泄漏）；只读（首期不提供远端写）。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { listTerminalToolProfiles, resolveSftpProfileSnapshot } from '../terminal/terminalProfileStore';
import {
	closeTerminalSftpConnection,
	downloadTerminalSftpFile,
	listTerminalSftpDirectory,
	openTerminalSftpConnection,
	statTerminalSftpPath,
} from '../terminal/terminalSftpService';
import { SSH_PROMPT_DOC } from './ideUrlPromptDocs';
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';

/** 远端文本内联上限（超限指引用终端/SFTP 下载工作流） */
const SSH_TEXT_MAX_BYTES = 1024 * 1024;

/**
 * 解析 ssh:// URL 的 profile 段与远程路径。
 * @param url 已解析 URL
 * @returns profile 名与远程路径
 */
function parseSshTarget(url: InternalUrl): { profile: string; remotePath: string } {
	const profile = url.rawHost || url.hostname;
	const rawPathname = url.rawPathname ?? url.pathname;
	let remotePath = '';
	try {
		remotePath = decodeURIComponent(rawPathname || '/');
	} catch {
		throw new Error(`Invalid URL encoding in ssh:// path: ${url.href}`);
	}
	return { profile, remotePath };
}

/**
 * 渲染远端目录列表资源。
 * @param url 已解析 URL
 * @param entries 目录条目
 * @returns 资源
 */
function buildDirectoryResource(
	url: InternalUrl,
	entries: Array<{ name: string; type: string; size: number }>,
): InternalResource {
	const content =
		entries.length === 0
			? '(empty directory)'
			: entries
					.map((entry) => `${entry.name}${entry.type === 'd' || entry.type === 'directory' ? '/' : ''}`)
					.join('\n');
	return {
		url: url.href,
		content,
		contentType: 'text/plain',
		size: Buffer.byteLength(content, 'utf-8'),
		immutable: true,
		isDirectory: true,
	};
}

/**
 * ssh:// 协议 handler（远程只读；连接按需建立、用后释放）。
 */
export class IdeSshUrlHandler implements ProtocolHandler {
	readonly scheme = 'ssh';
	readonly spec: SchemeSpec = {
		backing: 'remote',
		selectors: 'lines',
		immutable: true,
		// info 远程访问属特权操作（readTier=exec）
		readTier: 'exec',
	};

	/** 文档面：恒广告（远端能力由 Profile 配置决定） */
	promptDoc(): string | undefined {
		return SSH_PROMPT_DOC;
	}

	/**
	 * 解析远端资源：目录给列表，文件给内容（超 1MiB 指引下载工作流）。
	 * @param url 已解析 URL
	 * @param _context 未用上下文（Profile 体系为进程级）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, _context?: ResolveContext): Promise<InternalResource> {
		const { profile, remotePath } = parseSshTarget(url);
		if (!profile) {
			const names = (await listTerminalToolProfiles()).map((item) => item.name).join(', ') || '（无）';
			throw new Error(`ssh:// URL requires a profile: ssh://<profile>/<path>\nAvailable profiles: ${names}`);
		}
		const snapshot = await resolveSftpProfileSnapshot(profile);
		if (!snapshot) {
			const names = (await listTerminalToolProfiles())
				.filter((item) => item.kind === 'ssh')
				.map((item) => item.name)
				.join(', ');
			throw new Error(`Unknown SSH profile: ${profile}\nAvailable SSH profiles: ${names || '（无）'}`);
		}

		const opened = await openTerminalSftpConnection(snapshot);
		if (!opened.ok) {
			// info 需要交互认证时诚实报错（不可自动化的密码场景）
			const authHint = opened.authRequired ? `（需要${opened.authRequired.kind === 'password' ? '密码' : '私钥口令'}交互认证）` : '';
			throw new Error(`SSH connect failed for ${profile}${authHint}: ${opened.error}`);
		}
		try {
			const stat = await statTerminalSftpPath(opened.connectionId, remotePath);
			// info 目录：列表
			if (stat && (stat as { isDirectory?: boolean }).isDirectory === true) {
				const entries = await listTerminalSftpDirectory(opened.connectionId, remotePath);
				return buildDirectoryResource(url, entries.map((entry) => ({ name: entry.name, type: entry.type, size: entry.size })));
			}
			const size = Number((stat as { size?: number })?.size ?? 0);
			if (size > SSH_TEXT_MAX_BYTES) {
				throw new Error(
					`Remote file ${remotePath} is ${size} bytes (exceeds ${SSH_TEXT_MAX_BYTES}); use the terminal/SFTP panel to download it, or a smaller file.`,
				);
			}
			// info 文件：下载到临时文件读取后清理（SFTP 管道无内存读原语）
			const tempPath = path.join(os.tmpdir(), `yuna-ssh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
			try {
				await downloadTerminalSftpFile(opened.connectionId, remotePath, tempPath);
				const content = await fs.readFile(tempPath, 'utf8');
				return {
					url: url.href,
					content,
					contentType: 'text/plain',
					size: Buffer.byteLength(content, 'utf-8'),
					immutable: true,
				};
			} finally {
				await fs.rm(tempPath, { force: true }).catch(() => undefined);
			}
		} finally {
			// info 用后释放连接（防泄漏）
			await closeTerminalSftpConnection(opened.connectionId).catch(() => undefined);
		}
	}

	/**
	 * profile 名补全候选（仅 ssh 类型）。
	 * @param _query 未用查询
	 * @param _context 未用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, _context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		const profiles = await listTerminalToolProfiles();
		return profiles
			.filter((item) => item.kind === 'ssh')
			.map((item) => ({ value: item.name, description: item.target }));
	}
}
