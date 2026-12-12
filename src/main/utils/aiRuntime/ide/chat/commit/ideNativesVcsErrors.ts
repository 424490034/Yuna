/**
 * 原生 Git 引擎适配层的错误面：把原生 VcsError 归一化为携带 code/stdout/stderr 的错误。
 *
 * 不依赖 instanceof（原生错误由 Rust 在 JS 线程构造），按 name 字段识别。
 */

/** 原生引擎能力缺失时统一给出的修复提示 */
export const REPAIR_HINT = `请先运行 node scripts/bundle-ide-tool.mjs`;

/** 原生错误形态 */
interface NativeVcsErrorShape {
	name?: unknown;
	code?: unknown;
	message?: unknown;
	stdout?: unknown;
	stderr?: unknown;
}

/** 原生引擎错误：保留 code/stdout/stderr，供上层按 code 分流 */
export class IdeNativesError extends Error {
	readonly code: string;
	readonly stdout: string;
	readonly stderr: string;

	constructor(input: { code: string; message: string; stdout?: string; stderr?: string }) {
		super(input.message);
		this.name = 'IdeNativesError';
		this.code = input.code;
		this.stdout = input.stdout ?? '';
		this.stderr = input.stderr ?? '';
	}
}

/** 判断是否为适配层错误 */
export function isIdeNativesError(error: unknown, code?: string): error is IdeNativesError {
	return error instanceof IdeNativesError && (code === undefined || error.code === code);
}

/** 判断原生 VcsError；不依赖 instanceof */
function isNativeVcsError(error: unknown): error is NativeVcsErrorShape {
	return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'VcsError';
}

/** 读取字符串字段 */
function readString(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

/** 判断是否为索引锁冲突 */
function isIndexLockError(message: string, stderr: string): boolean {
	return /index\.lock|could not lock|unable to create .*lock/i.test(`${message}\n${stderr}`);
}

/** 把原生错误映射为适配层错误；索引锁改为可读中文提示 */
export function mapNativeError(error: unknown): IdeNativesError {
	if (error instanceof IdeNativesError) return error;
	if (isNativeVcsError(error)) {
		const code = readString(error.code) || 'VcsError';
		const message = readString(error.message) || code;
		const stderr = readString(error.stderr);
		if (isIndexLockError(message, stderr)) {
			return new IdeNativesError({
				code: 'IndexLocked',
				message: '共享索引被占用（index.lock），请结束占用该索引的 Git 操作后重试。',
				stdout: readString(error.stdout),
				stderr,
			});
		}
		return new IdeNativesError({ code, message, stdout: readString(error.stdout), stderr });
	}
	if (error instanceof Error) return new IdeNativesError({ code: 'Unknown', message: error.message });
	return new IdeNativesError({ code: 'Unknown', message: String(error) });
}

/** 组装可用性错误 */
export function unavailable(detail: string): IdeNativesError {
	return new IdeNativesError({ code: 'Unavailable', message: `本地 Git 提交引擎不可用：${detail}。${REPAIR_HINT}。` });
}
