/**
 * 远端 POSIX 路径核心。
 *
 * 口径：
 * - 只做字面量规范化（统一 `/`、消除 `.`/`..`、补前导 `/`），不解析远端符号链接；
 * - HOME 相对路径展开后必须仍在 HOME 内，借 `..` 上跳越界一律拒绝。
 */

/** HOME 相对路径解析结果 */
export type SshHomePathResolution =
	| { ok: true; path: string }
	| { ok: false; reason: 'invalid-home' | 'escapes-home' };

/**
 * 规范化远端绝对路径。
 * @param remotePath 原始路径
 * @returns 以 `/` 开头的规范路径
 */
export function normalizeSshRemotePath(remotePath: string): string {
	const raw = String(remotePath ?? '').trim();
	if (!raw || raw === '.') {
		return '/';
	}
	const input = raw.replace(/\\/g, '/');
	const absolute = input.startsWith('/') ? input : `/${input}`;
	const segments = absolute.split('/');
	const next: string[] = [];
	for (const segment of segments) {
		if (!segment || segment === '.') {
			continue;
		}
		if (segment === '..') {
			next.pop();
			continue;
		}
		next.push(segment);
	}
	return `/${next.join('/')}` || '/';
}

/**
 * 拼接远端父路径与子项名称。
 * @param basePath 父路径
 * @param name 子项名称
 * @returns 规范化的绝对路径
 */
export function joinSshRemotePath(basePath: string, name: string): string {
	return normalizeSshRemotePath(`${normalizeSshRemotePath(basePath)}/${String(name ?? '').replace(/^\/+/, '')}`);
}

/**
 * 展开 HOME 相对路径并校验边界。
 * @param home 远端 HOME（绝对路径）
 * @param suffix `/~` 之后的路径片段（可为空串）
 * @returns 解析结果
 */
export function resolveSshHomeRelativePath(home: string, suffix: string): SshHomePathResolution {
	if (!home.startsWith('/') || home.includes('\0')) {
		return { ok: false, reason: 'invalid-home' };
	}
	const base = normalizeSshRemotePath(home);
	const target = normalizeSshRemotePath(`${base}${suffix}`);
	if (target !== base && !target.startsWith(`${base === '/' ? '' : base}/`)) {
		return { ok: false, reason: 'escapes-home' };
	}
	return { ok: true, path: target };
}
