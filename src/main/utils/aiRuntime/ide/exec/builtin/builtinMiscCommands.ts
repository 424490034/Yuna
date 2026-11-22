/**
 * 通用内建命令：echo、true、false、pwd、sleep。
 */
import type {
	BuiltinCommandOutcome,
	ShellBuiltinCommand,
} from './builtinCommandTypes';

/** 反斜杠转义映射（-e 模式） */
const ESCAPES: Record<string, string> = {
	n: '\n',
	t: '\t',
	r: '\r',
	a: '\u0007',
	b: '\b',
	f: '\f',
	v: '\v',
	'\\': '\\',
};

/** setTimeout 单次上限（超过需分片） */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * 处理 -e 模式的反斜杠转义。
 * @param text 原始文本
 * @returns 转义结果与是否遇到 \c（抑制剩余输出与换行）
 */
function interpretEscapes(text: string): { text: string; stop: boolean } {
	let output = '';
	for (let index = 0; index < text.length; index += 1) {
		const ch = text[index];
		if (ch !== '\\') {
			output += ch;
			continue;
		}
		const next = text[index + 1];
		if (next === undefined) {
			output += '\\';
			break;
		}
		if (next === 'c') return { text: output, stop: true };
		const mapped = ESCAPES[next];
		if (mapped !== undefined) {
			output += mapped;
		} else {
			output += `\\${next}`;
		}
		index += 1;
	}
	return { text: output, stop: false };
}

/**
 * 单次可取消等待。
 * @param ms 毫秒
 * @param signal 取消信号
 * @returns 正常结束返回 true；被取消返回 false
 */
function waitOnce(ms: number, signal?: AbortSignal): Promise<boolean> {
	return new Promise<boolean>((resolve) => {
		if (signal?.aborted) {
			resolve(false);
			return;
		}
		let settled = false;
		const finish = (completed: boolean): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			signal?.removeEventListener('abort', onAbort);
			resolve(completed);
		};
		const timer = setTimeout(() => finish(true), ms);
		const onAbort = (): void => finish(false);
		signal?.addEventListener('abort', onAbort, { once: true });
	});
}

/**
 * 可取消的分片等待（规避 setTimeout 上限）。
 * @param totalMs 总毫秒
 * @param signal 取消信号
 * @returns 正常结束返回 true；被取消返回 false
 */
async function waitWithSignal(totalMs: number, signal?: AbortSignal): Promise<boolean> {
	let remaining = Math.max(0, totalMs);
	while (remaining > 0) {
		const slice = Math.min(remaining, MAX_TIMER_MS);
		const completed = await waitOnce(slice, signal);
		if (!completed) return false;
		remaining -= slice;
	}
	return true;
}

/**
 * 解析单个 sleep 操作数。
 * @param token 操作数文本
 * @returns 毫秒数；支持 inf/infinity，非法返回 null
 */
function parseDuration(token: string): number | null {
	if (/^\+?(?:inf|infinity)$/i.test(token.trim())) return Number.POSITIVE_INFINITY;
	const match = /^(\d+(?:\.\d+)?|\.\d+)([smhd]?)$/.exec(token.trim());
	if (!match) return null;
	const value = Number(match[1]);
	const unit = match[2];
	const factor = unit === 'm' ? 60 : unit === 'h' ? 3600 : unit === 'd' ? 86_400 : 1;
	return value * factor * 1000;
}

/** echo 命令实现 */
export const echoCommand: ShellBuiltinCommand = {
	name: 'echo',
	usage: 'echo [-neE] [STRING...]',
	run(args): BuiltinCommandOutcome | null {
		let newline = true;
		let interpret = false;
		let index = 0;
		// info 仅解析前导选项，遇到非选项即结束
		while (index < args.length) {
			const arg = args[index];
			if (!/^-[neE]+$/.test(arg)) break;
			for (const flag of arg.slice(1)) {
				if (flag === 'n') newline = false;
				if (flag === 'e') interpret = true;
				if (flag === 'E') interpret = false;
			}
			index += 1;
		}
		const joined = args.slice(index).join(' ');
		const processed = interpret ? interpretEscapes(joined) : { text: joined, stop: false };
		const suffix = newline && !processed.stop ? '\n' : '';
		return { stdout: `${processed.text}${suffix}`, stderr: '', exitCode: 0 };
	},
};

/** true 命令实现 */
export const trueCommand: ShellBuiltinCommand = {
	name: 'true',
	usage: 'true',
	run(): BuiltinCommandOutcome {
		return { stdout: '', stderr: '', exitCode: 0 };
	},
};

/** false 命令实现 */
export const falseCommand: ShellBuiltinCommand = {
	name: 'false',
	usage: 'false',
	run(): BuiltinCommandOutcome {
		return { stdout: '', stderr: '', exitCode: 1 };
	},
};

/** pwd 命令实现 */
export const pwdCommand: ShellBuiltinCommand = {
	name: 'pwd',
	usage: 'pwd',
	run(_args, context): BuiltinCommandOutcome {
		return { stdout: `${context.cwd}\n`, stderr: '', exitCode: 0 };
	},
};

/** sleep 命令实现 */
export const sleepCommand: ShellBuiltinCommand = {
	name: 'sleep',
	usage: 'sleep NUMBER[smhd]...',
	async run(args, context): Promise<BuiltinCommandOutcome | null> {
		if (args.length === 0) return null;
		let totalMs = 0;
		for (const token of args) {
			const parsed = parseDuration(token);
			if (parsed === null) {
				return {
					stdout: '',
					stderr: `sleep: invalid time interval '${token}'\n`,
					exitCode: 1,
				};
			}
			totalMs += parsed;
		}
		// info 无限等待且无取消信号时交回系统 shell，避免进程内永久挂起
		if (!Number.isFinite(totalMs)) {
			if (!context.signal) return null;
			await waitForever(context.signal);
			return { stdout: '', stderr: '', exitCode: 130, canceled: true };
		}
		const completed = await waitWithSignal(totalMs, context.signal);
		if (!completed) return { stdout: '', stderr: '', exitCode: 130, canceled: true };
		return { stdout: '', stderr: '', exitCode: 0 };
	},
};

/**
 * 等待直到信号取消。
 * @param signal 取消信号
 * @returns 取消时返回 true
 */
function waitForever(signal: AbortSignal): Promise<boolean> {
	return new Promise<boolean>((resolve) => {
		if (signal.aborted) {
			resolve(true);
			return;
		}
		signal.addEventListener('abort', () => resolve(true), { once: true });
	});
}
