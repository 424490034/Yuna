/**
 * workspaceFile — 工作区文件原始字节 / 元信息（GET /ide/workspace/file）。
 *
 * 扩展宿主与工作台在 `file://` 方案下按需读取工作区文件；本端点从磁盘读出内容并回写
 * （读模式回原始字节，不做 JSON 包装 / base64；stat 模式回 JSON 元信息）。
 * 仅放行落在**当前窗口工作区根之内**的绝对路径，越界一律拒绝（口径与工作区 LSP 沙箱一致）。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { LogicFuncProps } from '../../router';
import { buildCurrentFolders, readWorkspaceSnapshotV2 } from './workspaceSnapshot';
import { buildFoldersForWindowEntry, readWindowRootEntryForCaller } from './workspaceWindowRoots';

type Props = LogicFuncProps<unknown, unknown>;

/** 取查询参数中的非空字符串（缺失、空白或非字符串返回 null） */
function queryString(value: unknown): string | null {
	if (typeof value !== 'string') {
		return null;
	}
	return value.trim().length > 0 ? value : null;
}

/** 本机回环主机名白名单（nodeServer 仅限本机消费） */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** 校验请求 Host 是否为本机回环（防 DNS rebinding 使恶意网页同域后读取工作区文件） */
function isLoopbackHost(host: unknown): boolean {
	if (typeof host !== 'string' || host.length === 0) {
		return false;
	}
	const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : (host.split(':')[0] ?? '');
	return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase());
}

/** 当前窗口允许读取的工作区根绝对路径（无窗口身份时按全局快照） */
function allowedRoots(yunaWinId: string): string[] {
	const snapshot = readWorkspaceSnapshotV2();
	const entry = readWindowRootEntryForCaller(yunaWinId || undefined);
	const folders = entry ? buildFoldersForWindowEntry(snapshot, entry) : buildCurrentFolders(snapshot);
	return folders
		.map((folder) => folder.absPath)
		.filter((value): value is string => typeof value === 'string' && value.length > 0);
}

/** 目标绝对路径是否落在任一允许根之内（path.relative 规避前缀误判） */
function isInsideAnyRoot(target: string, roots: readonly string[]): boolean {
	const abs = path.resolve(target);
	return roots.some((root) => {
		const rel = path.relative(path.resolve(root), abs);
		return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
	});
}

/** GET /ide/workspace/file?path=<绝对路径>&yunaWinId=<窗口>&mode=read|stat */
export default async function (props: Props): Promise<void> {
	const req = props.requestBody;
	const res = props.responseBody;
	// info 加固：仅接受本机回环 Host，阻断恶意网页经 DNS rebinding 同域后读取工作区文件
	if (!isLoopbackHost(req.headers.host)) {
		res.status(403).json({ ok: false, error: 'forbidden-host' });
		return;
	}
	const rawPath = queryString(req.query.path);
	if (!rawPath || !path.isAbsolute(rawPath)) {
		res.status(400).json({ ok: false, error: 'invalid-query' });
		return;
	}
	const yunaWinId = queryString(req.query.yunaWinId) ?? '';
	if (!isInsideAnyRoot(rawPath, allowedRoots(yunaWinId))) {
		res.status(403).json({ ok: false, error: 'path-outside-workspace' });
		return;
	}
	const mode = queryString(req.query.mode) ?? 'read';
	try {
		if (mode === 'stat') {
			const stat = await fsp.stat(rawPath);
			res.setHeader('Cache-Control', 'no-store');
			res.status(200).json({
				ok: true,
				type: stat.isDirectory() ? 'directory' : 'file',
				size: stat.isDirectory() ? 0 : stat.size,
			});
			return;
		}
		const buffer = await fsp.readFile(rawPath);
		res.setHeader('Cache-Control', 'no-store');
		res.setHeader('Content-Type', 'application/octet-stream');
		res.status(200).send(buffer);
	} catch (error) {
		res.status(404).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
	}
}
