/**
 * findTreeCore — find 级联的可检索文件集与模型友好树形清单
 *
 * 文件集文件集过滤统一口径：先按目录/文件/后缀拒绝构建噪音、锁文件、
 * 二进制与凭据材料；树形清单按深度输出 `#` 头与带 tag 的文件行，供判官
 * 同时看到文件名、大小与目录位置。
 */

import path from 'node:path';

import {
	DEFAULT_WORKSPACE_SKIP_DIRS,
	listWorkspaceRelativeFiles,
} from '../workspaceContextCore';

/** 可检索文件条目 */
export interface FindFileEntry {
	/** 工作区相对路径（正斜杠） */
	rel: string;
	/** 绝对路径 */
	path: string;
	/** 字节大小（未知时为 0） */
	size: number;
}

/** 拒绝目录（统一口径，额外目录由工作区枚举自带忽略集覆盖） */
const DENY_DIRS: Record<string, true> = {
	'.git': true,
	node_modules: true,
	target: true,
	dist: true,
	build: true,
	out: true,
	'.next': true,
	'.nuxt': true,
	'.turbo': true,
	'.cache': true,
	__pycache__: true,
	'.venv': true,
	venv: true,
	'.tox': true,
	coverage: true,
	'.idea': true,
	'.vscode': true,
	'.gradle': true,
	'.mypy_cache': true,
	'.pytest_cache': true,
	'.ruff_cache': true,
	'.parcel-cache': true,
};

/** 拒绝文件（锁文件/系统元数据） */
const DENY_FILES: Record<string, true> = {
	'Cargo.lock': true,
	'package-lock.json': true,
	'yarn.lock': true,
	'pnpm-lock.yaml': true,
	'bun.lock': true,
	'bun.lockb': true,
	'poetry.lock': true,
	'Pipfile.lock': true,
	'composer.lock': true,
	'Gemfile.lock': true,
	'go.sum': true,
	'flake.lock': true,
	'.DS_Store': true,
	'Thumbs.db': true,
};

/** 凭据文件精确名单（永不列出/读取） */
const SECRET_FILES: Record<string, true> = {
	'.env': true,
	'.envrc': true,
	'.netrc': true,
	'.npmrc': true,
	'.pypirc': true,
	'.pgpass': true,
	'.boto': true,
	'.s3cfg': true,
	'.dockercfg': true,
	'.git-credentials': true,
	'.htpasswd': true,
	htpasswd: true,
	credentials: true,
	'credentials.json': true,
	'client_secret.json': true,
	'service-account.json': true,
	id_rsa: true,
	id_dsa: true,
	id_ecdsa: true,
	id_ed25519: true,
};

/** 凭据后缀 */
const SECRET_EXT: readonly string[] = [
	'pem', 'key', 'p12', 'pfx', 'jks', 'keystore', 'bks', 'ppk', 'kdbx',
	'gpg', 'pgp', 'asc', 'der', 'crt', 'cer', 'tfvars', 'tfvars.json',
	'tfstate', 'tfstate.backup',
];

/** 二进制/媒体后缀 */
const BINARY_EXT: readonly string[] = [
	'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'bmp', 'tiff', 'psd',
	'svg', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'zip', 'gz', 'tgz', 'tar',
	'bz2', 'xz', 'zst', '7z', 'rar', 'pdf', 'mp3', 'mp4', 'mov', 'avi', 'mkv',
	'wav', 'ogg', 'flac', 'wasm', 'so', 'dylib', 'dll', 'exe', 'o', 'a',
	'class', 'jar', 'pyc', 'pyo', 'bin', 'dat', 'db', 'sqlite', 'sqlite3',
	'lock', 'map', 'min.js', 'min.css', 'snap', 'pb', 'onnx', 'safetensors',
	'parquet', 'arrow', 'ipynb',
];

/** 允许的 env 模板 */
const ENV_TEMPLATES: Record<string, true> = {
	'.env.example': true,
	'.env.sample': true,
	'.env.template': true,
	'.env.dist': true,
};

/** lower 是否以某个后缀结尾 */
function hasExt(lower: string, exts: readonly string[]): boolean {
	return exts.some((ext) => lower.length > ext.length && lower.endsWith(`.${ext}`));
}

/** 是否为凭据材料 */
function isSecretFile(name: string): boolean {
	if (Object.hasOwn(SECRET_FILES, name)) {
		return true;
	}
	if (name.startsWith('.env.')) {
		return !Object.hasOwn(ENV_TEMPLATES, name);
	}
	return hasExt(name.toLowerCase(), SECRET_EXT);
}

/** 根相对路径是否可检索 */
export function eligibleFile(rel: string, size: number, includeHidden: boolean): boolean {
	if (size <= 0) {
		return false;
	}
	const segments = rel.split('/');
	const name = segments[segments.length - 1] ?? '';
	for (let index = 0; index < segments.length - 1; index += 1) {
		const dir = segments[index] ?? '';
		if (Object.hasOwn(DENY_DIRS, dir) || (!includeHidden && dir.startsWith('.'))) {
			return false;
		}
	}
	if (!includeHidden && name.startsWith('.')) {
		return false;
	}
	return !Object.hasOwn(DENY_FILES, name) && !isSecretFile(name) && !hasExt(name.toLowerCase(), BINARY_EXT);
}

/**
 * 列出工作区可检索文件（不 stat 全量；大小由调用方只对候选补齐）。
 * @param root 工作区根
 * @returns 可检索文件条目（size 暂为 0）
 */
export async function listFindFiles(root: string): Promise<FindFileEntry[]> {
	const rels = await listWorkspaceRelativeFiles(root, Number.POSITIVE_INFINITY, {
		includeDotDirs: false,
		ignoreDirs: [...DEFAULT_WORKSPACE_SKIP_DIRS],
	});
	const entries: FindFileEntry[] = [];
	for (const rel of rels) {
		if (!eligibleFile(rel, 1, false)) {
			continue;
		}
		entries.push({ rel, path: path.resolve(root, rel), size: 0 });
	}
	entries.sort((a, b) => a.rel.localeCompare(b.rel));
	return entries;
}

/** 人类可读字节数 */
export function humanSize(bytes: number): string {
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return unit === 0 ? `${bytes} B` : `${value.toFixed(1)} ${units[unit]}`;
}

/** 带全局序号的树条目 */
type IndexedFindFileEntry = FindFileEntry & { index: number };

/** 目录树节点（仅文件） */
interface TreeDir {
	/** 子目录 */
	dirs: Map<string, TreeDir>;
	/** 当前目录文件 */
	files: IndexedFindFileEntry[];
}

/** 新建树节点 */
function newTreeDir(): TreeDir {
	return { dirs: new Map(), files: [] };
}

/** 渲染一个目录节点（depth 从 0 开始） */
function renderDir(node: TreeDir, depth: number, tagOf: (index: number) => string, out: string[]): void {
	for (const [name, child] of node.dirs) {
		out.push(`${'#'.repeat(depth + 1)} ${name}/`);
		renderDir(child, depth + 1, tagOf, out);
	}
	for (const entry of node.files) {
		const base = entry.rel.slice(entry.rel.lastIndexOf('/') + 1);
		out.push(`${'#'.repeat(depth + 1)} ${tagOf(entry.index)} ${base} (${humanSize(entry.size)})`);
	}
}

/**
 * 模型友好的目录树清单：每个文件行携带 entryKey tag。
 * @param entries 文件条目（需带 index）
 * @param tagOf tag 生成器
 * @returns 树文本
 */
export function renderFindTree(
	entries: ReadonlyArray<FindFileEntry & { index: number }>,
	tagOf: (index: number) => string,
): string {
	const root = newTreeDir();
	for (const entry of entries) {
		const segments = entry.rel.split('/');
		let node = root;
		for (let i = 0; i < segments.length - 1; i += 1) {
			const dir = segments[i] ?? '';
			let child = node.dirs.get(dir);
			if (!child) {
				child = newTreeDir();
				node.dirs.set(dir, child);
			}
			node = child;
		}
		node.files.push(entry);
	}
	const out: string[] = [];
	renderDir(root, 0, tagOf, out);
	return out.join('\n');
}

