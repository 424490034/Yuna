/**
 * shellIntegrationOscCodec：OSC 633 协议纯函数（转义/还原、K=V 解析、终结符推导、cwd 归一）。
 * 无终端依赖，便于单测；与本地启发式并存，序列可信时优先采用。
 */

/** OSC 633 命令码（VS Code 系） */
export const enum ShellIntegrationOscPt {
	/** 提示符起始 */
	PromptStart = 'A',
	/** 命令起始（用户输入区起点） */
	CommandStart = 'B',
	/** 命令执行（输出开始前） */
	CommandExecuted = 'C',
	/** 命令结束（可选退出码；空表示未执行命令） */
	CommandFinished = 'D',
	/** 显式上报命令行（转义后的命令行 + 可选 nonce） */
	CommandLine = 'E',
	/** 续行起始 */
	ContinuationStart = 'F',
	/** 续行结束 */
	ContinuationEnd = 'G',
	/** 右提示符起始 */
	RightPromptStart = 'H',
	/** 右提示符结束 */
	RightPromptEnd = 'I',
	/** 属性赋值 */
	Property = 'P',
	/** 缓冲区标记 */
	SetMark = 'SetMark',
	/** 完整环境上报（JSON + nonce） */
	EnvJson = 'EnvJson',
	/** 环境单项删除 */
	EnvSingleDelete = 'EnvSingleDelete',
	/** 环境单项收集开始 */
	EnvSingleStart = 'EnvSingleStart',
	/** 环境单项写入 */
	EnvSingleEntry = 'EnvSingleEntry',
	/** 环境单项收集结束 */
	EnvSingleEnd = 'EnvSingleEnd',
}

/** OSC 633 属性键 */
export const enum ShellIntegrationOscProp {
	/** 当前工作目录 */
	Cwd = 'Cwd',
	/** 是否 Windows pty（conpty） */
	IsWindows = 'IsWindows',
	/** 续行提示符 */
	ContinuationPrompt = 'ContinuationPrompt',
	/** 是否富命令检测（序列位置可信） */
	HasRichCommandDetection = 'HasRichCommandDetection',
	/** 提示符原文（终结符推导用） */
	Prompt = 'Prompt',
	/** 提示符类型（starship / oh-my-posh / posh-git / p10k / oh-my-zsh） */
	PromptType = 'PromptType',
	/** 任务终端标记（禁用命令存储） */
	Task = 'Task',
}

/** OSC 协议编号（上游 ShellIntegrationOscPs） */
export const enum ShellIntegrationOscPs {
	/** FinalTerm 先驱序列 */
	FinalTerm = 133,
	/** VS Code 系序列 */
	VSCode = 633,
	/** iTerm 系序列 */
	ITerm = 1337,
	/** OSC 7 cwd 上报 */
	SetCwd = 7,
	/** ConEmu Windows 友好 cwd 上报 */
	SetWindowsFriendlyCwd = 9,
}

/** iTerm 序列命令码 */
export const enum ITermOscPt {
	/** 缓冲区标记 */
	SetMark = 'SetMark',
	/** cwd 上报（CurrentDir=） */
	CurrentDir = 'CurrentDir',
}

/** OSC 633 一条序列的切分结果 */
export type Osc633Parts = {
	/** 命令码（A/B/C/D/E/F/G/P 等） */
	command: string;
	/** 分号切分后的参数（原始转义态，未还原） */
	args: string[];
};

/**
 * 切分一条 OSC 633 载荷：首个 `;` 前为命令码，其后按 `;` 切参数。
 */
export function splitOsc633(data: string): Osc633Parts {
	const argsIndex = data.indexOf(';');
	const command = argsIndex === -1 ? data : data.substring(0, argsIndex);
	const args = argsIndex === -1 ? [] : data.substring(argsIndex + 1).split(';');
	return { command, args };
}

/**
 * OSC 633 转义串还原（仅还原；无反向序列化——本项目无 pty 回放链路，见设计文档第十章）：
 * `\x41` 还原为字符，`\\` 还原为 `\`；非法转义（如 `\xZZ`）保持原样。
 */
export function deserializeOsc633Message(message: string): string {
	return message.replaceAll(
		// info 反斜杠后跟转义操作符：另一个反斜杠，或 x + 两位十六进制
		/\\(\\|x([0-9a-f]{2}))/gi,
		// info 十六进制值解析为字符；否则操作符本身为 `\`，去转义后原样返回
		(_match: string, op: string, hex?: string) => (hex ? String.fromCharCode(parseInt(hex, 16)) : op),
	);
}

/** K=V 解析结果（无 `=` 时 value 为 undefined） */
export type KeyValueAssignment = { key: string; value: string | undefined };

/**
 * 解析 `K=V` 赋值串：按首个 `=` 切分；无 `=` 时 value 为 undefined。
 */
export function parseKeyValueAssignment(message: string): KeyValueAssignment {
	const separatorIndex = message.indexOf('=');
	if (separatorIndex === -1) {
		return { key: message, value: undefined };
	}
	return {
		key: message.substring(0, separatorIndex),
		value: message.substring(1 + separatorIndex),
	};
}

/** 标记序列解析结果 */
export type MarkSequenceResult = { id?: string; hidden?: boolean };

/**
 * 解析 SetMark 序列参数：`Hidden` 置 hidden；`Id=<string>` 提取 id。
 */
export function parseMarkSequence(sequence: (string | undefined)[]): MarkSequenceResult {
	let id: string | undefined;
	let hidden = false;
	for (const property of sequence) {
		// info 防御性跳过（实践中不应出现）
		if (property === undefined) {
			continue;
		}
		if (property === 'Hidden') {
			hidden = true;
		}
		if (property.startsWith('Id=')) {
			id = property.substring(3);
		}
	}
	return { id, hidden };
}

/**
 * cwd 清洗：剥除外层成对引号，Windows 盘符大写（平台由调用方传入，渲染层无 Node 全局 process）。
 */
export function sanitizeCwd(cwd: string, platform: string): string {
	// info 引号包裹的 cwd 剥壳（上游 #160109）
	if (/^['"].*['"]$/.test(cwd)) {
		cwd = cwd.substring(1, cwd.length - 1);
	}
	// info Windows 平台盘符大写（上游 #9448）
	if (platform === 'win32' && cwd && cwd[1] === ':') {
		return cwd[0].toUpperCase() + cwd.substring(1);
	}
	return cwd;
}

/** ESC 控制字符码位（协议层正则经 RegExp 动态构造，避免控制字符字面量） */
const ESC = String.fromCharCode(27);

/** CSI 转义序列（上游 xterm ctlseqs 定义） */
const CSI_SEQUENCE = new RegExp(`(?:${ESC}\\[|\\x9b)[=?>!]?[\\d;:]*["$#'* ]?[a-zA-Z@^\`{}|~]`);
/** OSC 转义序列（BEL/ST 结尾） */
const OSC_SEQUENCE = new RegExp(`(?:${ESC}\\]|\\x9d).*?(?:${ESC}\\\\|\\x07|\\x9c)`);
/** ESC 序列 */
const ESC_SEQUENCE = new RegExp(`${ESC}(?:[ #%()*+\\-./]?[a-zA-Z0-9|}~@])`);
/** 控制序列合集（动态构造，与上游一致） */
const CONTROL_SEQUENCES = new RegExp(`(?:${[CSI_SEQUENCE.source, OSC_SEQUENCE.source, ESC_SEQUENCE.source].join('|')})`, 'g');
/** PS1 非打印标记 `\[…\]` */
const PROMPT_NON_PRINTABLE = /\\\[.*?\\\]/g;

/**
 * 剥除字符串中的 ANSI 转义序列（CSI/OSC/ESC 全覆盖；仅模块内提示符清洗链使用）。
 */
function removeAnsiEscapeCodes(str: string): string {
	if (str) {
		str = str.replace(CONTROL_SEQUENCES, '');
	}
	return str;
}

/**
 * 清洗 UNIX 风格提示符串（PS1）：去转义序列 + 去 `\[…\]` 非打印标记。
 */
export function removeAnsiEscapeCodesFromPrompt(str: string): string {
	return removeAnsiEscapeCodes(str).replace(PROMPT_NON_PRINTABLE, '');
}

/**
 * 由提示符原文推导提示符终结符：
 * 取最后一行；`trim()` 后长度为 1 时返回未 trim 的整行（如 `$ `），
 * 否则返回自最后一个空格起的子串（含该空格，如 `me@host ❯` → ` ❯`）。
 * 无有效终结符（空行/空串）返回 undefined。
 */
export function derivePromptTerminator(prompt: string): string | undefined {
	const lastPromptLine = prompt.substring(prompt.lastIndexOf('\n') + 1);
	const trimmed = lastPromptLine.trim();
	// info 单字符提示符（如 ❯/$/#）整行即终结符，避免裁掉收尾空格导致无法匹配
	const terminator = trimmed.length === 1 ? lastPromptLine : lastPromptLine.substring(lastPromptLine.lastIndexOf(' '));
	return terminator || undefined;
}

/**
 * 去除提示符原文中的 SGR 颜色转义（`ESC[…m`），供终结符推导前清洗。
 */
export function stripSgrFromPrompt(prompt: string): string {
	return prompt.replace(new RegExp(`${ESC}\\[[0-9;]*m`, 'g'), '');
}
