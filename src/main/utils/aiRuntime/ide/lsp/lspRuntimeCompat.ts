/**
 * lspRuntimeCompat — 应用自身 Node 版本与注册表最低要求的比较。
 *
 * 只校验应用自带的 Node（语言服务器由本进程以 `node` 启动），与用户环境无关。
 */

/** 解析语义化版本为数字段（非法段按 0 处理） */
export function parseSemver(version: string): [number, number, number] {
	const [major = 0, minor = 0, patch = 0] = version
		.replace(/^v/i, '')
		.split('.')
		.map((segment) => Number.parseInt(segment, 10))
		.map((value) => (Number.isFinite(value) ? value : 0));
	return [major, minor, patch];
}

/** 比较语义化版本：a > b 返回正数，a < b 返回负数，相等返回 0 */
export function compareSemver(a: string, b: string): number {
	const left = parseSemver(a);
	const right = parseSemver(b);
	for (let index = 0; index < 3; index += 1) {
		const diff = left[index]! - right[index]!;
		if (diff !== 0) {
			return diff;
		}
	}
	return 0;
}

/** Node 版本校验结果 */
export interface NodeVersionCheck {
	/** 是否满足 */
	ok: boolean;
	/** 不满足时的说明（含两侧版本号） */
	reason?: string;
}

/**
 * 校验 Node 版本是否满足最低要求。
 * @param required 注册表声明的最低版本（缺省表示不校验）
 * @param current 当前应用 Node 版本（缺省取运行值）
 */
export function checkNodeVersion(required?: string, current = process.versions.node): NodeVersionCheck {
	if (!required) {
		return { ok: true };
	}
	if (compareSemver(current, required) >= 0) {
		return { ok: true };
	}
	return { ok: false, reason: `需要 Node ${required} 及以上，当前为 ${current}` };
}
