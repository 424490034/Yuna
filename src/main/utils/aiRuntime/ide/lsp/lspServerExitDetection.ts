/**
 * lspServerExitDetection — 语言服务器子进程退出识别与失败态。
 *
 * typescript-language-server 的 tsserver 子进程退出只体现在 wrapper 的
 * window/logMessage 中，wrapper 本身仍存活；若把它当作「无诊断」返回会交付
 * 未验证结果。这里把退出日志解析为结构化事件，并维护可复用的失败态，
 * 供连接层拒绝在途请求、快速失败后续调用。
 */
import { commandBasename } from './lspServerReloadCore';

/** tsserver 子进程退出日志前缀（含退出码与错误两种分支） */
export const TSSERVER_EXIT_LOG_RE = /^\[tsclient\] \[tsserver\] Exited(?:\. Code: (-?\d+)| with error\.)/;

/** tsserver 子进程退出事件 */
export interface LspTsserverExit {
	/** 退出码（无退出码的错误分支为 null） */
	code: number | null;
	/** 是否为无退出码的错误分支 */
	abnormal: boolean;
	/** 原始日志文本 */
	raw: string;
}

/** 语言服务器状态 */
export type LspServerStatus = 'running' | 'error';

/**
 * 解析 tsserver 退出日志。
 * @param message 服务器日志文本
 * @returns 命中时返回退出事件，否则 null
 */
export function matchTsserverExitLog(message: string): LspTsserverExit | null {
	const raw = message.trim();
	const match = TSSERVER_EXIT_LOG_RE.exec(raw);
	if (!match) {
		return null;
	}
	const code = match[1] === undefined ? null : Number(match[1]);
	return { code, abnormal: match[1] === undefined, raw };
}

/**
 * 判断命令是否启动 TypeScript 语言服务器。
 * 命令基名命中 typescript-language-server，或参数直接指向 tsserver。
 * @param command 可执行文件
 * @param args 启动参数
 * @returns 是否 TypeScript 语言服务器
 */
export function isTypeScriptLanguageServer(command: string, args: readonly string[] = []): boolean {
	if (isTypeScriptServerBasename(commandBasename(command))) {
		return true;
	}
	return args.some((arg) => {
		const trimmed = arg.trim();
		return isTypeScriptServerBasename(commandBasename(trimmed)) || /(?:^|[\\/])tsserver(?:\.js)?$/i.test(trimmed);
	});
}

/**
 * 判断可执行文件基名是否为 TypeScript 语言服务器。
 * @param basename 小写基名
 * @returns 是否匹配
 */
function isTypeScriptServerBasename(basename: string): boolean {
	return /^typescript-language-server(?:\.(?:exe|cmd|bat))?$/.test(basename);
}

/**
 * 构造 tsserver 退出失败态错误。
 * @param input 服务器标识与退出事件
 * @returns 带恢复提示的错误
 */
export function buildTsserverExitError(input: { serverId: string; exit: LspTsserverExit }): Error {
	const detail = input.exit.code === null ? 'without exit code' : `code=${input.exit.code}`;
	return new Error(
		`语言服务器 ${input.serverId} 的 tsserver 子进程已退出（${detail}）：诊断结果不可信。请运行 "lsp reload" 重启该服务器。`
	);
}

/**
 * 构造进程退出失败态错误。
 * @param input 服务器标识、退出码、信号与附加说明
 * @returns 带恢复提示的错误
 */
export function buildProcessExitError(input: {
	/** 服务器标识 */
	serverId: string;
	/** 退出码（被信号终止为 null） */
	code: number | null;
	/** 终止信号 */
	signal: string | null;
	/** 附加说明（如 stdout 提前关闭） */
	detail?: string;
}): Error {
	const code = input.code === null ? 'null' : String(input.code);
	const signal = input.signal ?? 'null';
	const suffix = input.detail ? `（${input.detail}）` : '';
	return new Error(
		`语言服务器 ${input.serverId} 异常退出（code=${code}, signal=${signal}）${suffix}：请运行 "lsp reload" 重试。`
	);
}

/** 语言服务器失败态：记录首个失败原因，拒绝全部在途请求并快速失败后续调用 */
export class LspServerExitTracker {
	/** 当前状态 */
	private state: LspServerStatus = 'running';
	/** 首个失败原因 */
	private failure: Error | null = null;
	/** 在途请求的中止器集合 */
	private readonly rejecters = new Set<(error: Error) => void>();

	/** 当前状态 */
	get status(): LspServerStatus {
		return this.state;
	}

	/** 首个失败原因（未失败为 null） */
	get error(): Error | null {
		return this.failure;
	}

	/** 是否已进入失败态 */
	get failed(): boolean {
		return this.failure !== null;
	}

	/**
	 * 登记一个在途请求的中止器。
	 * @param reject 失败时调用的拒绝函数
	 * @returns 解绑函数（请求正常结束后调用）
	 */
	track(reject: (error: Error) => void): () => void {
		// info 已失败后再登记的在途请求立即拒绝，避免落在拒绝批次之外挂起到超时
		if (this.failure) {
			reject(this.failure);
			return () => undefined;
		}
		this.rejecters.add(reject);
		return () => {
			this.rejecters.delete(reject);
		};
	}

	/**
	 * 标记失败并拒绝全部在途请求；仅首次生效。
	 * @param error 失败原因
	 * @returns 是否为首次失败
	 */
	fail(error: Error): boolean {
		if (this.failure) {
			return false;
		}
		this.failure = error;
		this.state = 'error';
		for (const reject of [...this.rejecters]) {
			try {
				reject(error);
			} catch {
				// info 单个中止器异常不影响其余请求被拒绝
			}
		}
		this.rejecters.clear();
		return true;
	}

	/** 若已失败则抛出记录的错误（供后续请求快速失败） */
	throwIfFailed(): void {
		if (this.failure) {
			throw this.failure;
		}
	}
}
