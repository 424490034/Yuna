/**
 * shell 后台自起意图判定：从命令文本识别 `&`、`nohup`、`setsid` 形态的后台作业。
 *
 * 纯函数模块：只做文本形态判定，不触及进程与平台能力，可直接单测。
 * 判定用于决定主进程侧是否建立受跟踪的后台作业表，以及该作业能否按进程组
 * 可靠追踪（`setsid` 会脱离原进程组/会话，纯主进程无法按组枚举与终止）。
 */

/** 后台自起机制 */
export type ShellBackgroundMechanism = 'amp' | 'nohup' | 'setsid';

/** 后台自起意图判定结果 */
export interface ShellBackgroundIntent {
  /** 是否会在前台 shell 之外留下后台进程 */
  isBackground: boolean;
  /** 命中的主要后台机制；无后台意图时为 null */
  mechanism: ShellBackgroundMechanism | null;
  /** 命令是否使用了 setsid（脱离原进程组，主进程无法按组可靠追踪） */
  escapesProcessGroup: boolean;
  /** 是否可在 POSIX 主进程侧按进程组追踪（后台且未脱离进程组） */
  trackableOnPosix: boolean;
  /** 是否可在 Windows 主进程侧追踪（需作业对象，纯 Node 主进程不可用） */
  trackableOnWindows: boolean;
}

/**
 * 去除命令中的单双引号片段，避免把引号内的字面量 `&`、`nohup`、`setsid` 误判为后台机制。
 * 仅做最小化处理：成对引号内容整体移除；未闭合引号按无内容处理。
 *
 * @param command 原始命令文本
 * @returns 去掉引号片段后的文本
 */
function stripQuotedSegments(command: string): string {
	// 结果字符累积
	const out: string[] = [];
	// 当前引号状态：null 表示不在引号内
	let quote: '"' | "'" | null = null;
	for (let i = 0; i < command.length; i += 1) {
		const ch = command[i];
		if (quote === null) {
			if (ch === '"' || ch === "'") {
				quote = ch;
				continue;
			}
			out.push(ch);
			continue;
		}
		// 引号内：遇到同种引号即闭合，其余字符整体丢弃
		if (ch === quote) {
			quote = null;
		}
	}
	return out.join('');
}

/**
 * 判定文本中是否存在后台运算符 `&`。
 * 排除 `&&`（逻辑与）、`&>`（重定向）以及 `>&`/`<&`（描述符复制）里的 `&`。
 *
 * @param text 已去除引号片段的命令文本
 * @returns 是否存在后台运算符
 */
function hasBackgroundAmpersand(text: string): boolean {
	for (let i = 0; i < text.length; i += 1) {
		if (text[i] !== '&') {
			continue;
		}
		// 前一个字符：`>`、`<`、`&` 时该 `&` 属于重定向或逻辑与，不算后台
		const prev = i > 0 ? text[i - 1] : '';
		if (prev === '>' || prev === '<' || prev === '&') {
			continue;
		}
		// 后一个字符：`&`、`>` 时属于逻辑与或重定向，不算后台
		const next = i + 1 < text.length ? text[i + 1] : '';
		if (next === '&' || next === '>') {
			continue;
		}
		return true;
	}
	return false;
}

/**
 * 把已去引号的文本切分为命令词（按空白与 shell 控制符）。
 *
 * @param text 已去除引号片段的命令文本
 * @returns 命令词列表
 */
function splitCommandWords(text: string): string[] {
	return text.split(/[\s;&|()<>]+/).filter((word) => word.length > 0);
}

/**
 * 判定词列表中是否含某可执行名（允许带路径前缀，取末段比较）。
 *
 * @param words 命令词列表
 * @param name 目标可执行名
 * @returns 是否命中
 */
function hasExecutable(words: readonly string[], name: string): boolean {
	return words.some((word) => {
		const base = word.split(/[\\/]/).pop();
		return base === name;
	});
}

/**
 * 判定命令是否使用 setsid 的分叉形态（`setsid -f` / `setsid --fork`）。
 * 启发式：出现 setsid 且词列表含 fork 标志即视为分叉（即时返回、留下后台进程）。
 *
 * @param words 命令词列表
 * @returns 是否分叉后台
 */
function hasSetsidFork(words: readonly string[]): boolean {
	if (!hasExecutable(words, 'setsid')) {
		return false;
	}
	return words.includes('-f') || words.includes('--fork');
}

/**
 * 判定是否应按「仅观察」登记后台作业（平台相关）。
 *
 * Windows 原生 shell 的 `&` 是命令分隔符/调用运算符而非后台运算符，且无 POSIX 进程组语义，
 * 因此 Windows 一律不按仅观察处理，避免把长活前台命令误判为后台而抑制结果投递与齐活判定。
 *
 * @param intent 后台自起意图
 * @param platform 运行平台
 * @returns 是否按仅观察登记
 */
export function isObserveOnlyBackground(
	intent: ShellBackgroundIntent,
	platform: NodeJS.Platform,
): boolean {
	return platform !== 'win32' && intent.isBackground;
}

/**
 * 解析命令的后台自起意图。
 *
 * 规则：
 * - 含 `&` 后台运算符或 `setsid` 分叉形态时视为后台自起；
 * - 机制优先级：setsid > nohup > amp（setsid 决定进程组能否追踪）；
 * - 仅 POSIX 且未使用 setsid 时可按进程组追踪；Windows 需作业对象，主进程不可用。
 *
 * @param command 命令文本
 * @returns 后台自起意图判定结果
 */
export function detectShellBackgroundIntent(command: string): ShellBackgroundIntent {
	const stripped = stripQuotedSegments(command);
	const words = splitCommandWords(stripped);
	const amp = hasBackgroundAmpersand(stripped);
	const setsid = hasExecutable(words, 'setsid');
	const nohup = hasExecutable(words, 'nohup');
	const setsidFork = hasSetsidFork(words);
	const isBackground = amp || setsidFork;
	// 机制：只有在确有后台自起时才给出触发器，否则为 null
	const mechanism: ShellBackgroundMechanism | null = !isBackground
		? null
		: setsid
			? 'setsid'
			: nohup
				? 'nohup'
				: 'amp';
	const escapesProcessGroup = setsid;
	return {
		isBackground,
		mechanism,
		escapesProcessGroup,
		// POSIX：后台且未脱离进程组才可按组枚举/终止
		trackableOnPosix: isBackground && !escapesProcessGroup,
		// Windows：无作业对象无法可靠追踪后台进程，恒为 false
		trackableOnWindows: false,
	};
}
