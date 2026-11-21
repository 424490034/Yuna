/**
 * 工具命令 shell 行适配：把纯工具命令行从 bash 文本中识别出来并派发。
 *
 * 仅接管「单条、无 shell 操作符」的命令行；复合命令、管道、重定向仍交回
 * 原 shell 路径，避免改变既有语义。执行记录按 toolCallId 暂存，供结果汇总。
 */
import { xdevEntries, type XdevState } from './ideXdevCore';
import { isMountableAsToolCommand } from './ideToolCommandCore';
import {
	runToolCommand,
	type ToolCommandApprove,
	type ToolCommandDispatch,
	type ToolCommandRunResult,
} from './ideToolCommandHostCore';

/** 解析后的工具命令行 */
export interface ParsedToolCommandLine {
	/** 命令名（规范工具名） */
	name: string;
	/** 命令参数 */
	argv: string[];
}

/** 需要拒绝的 shell 操作符（未加引号时出现即判定为复合命令） */
const SHELL_OPERATOR_CHARS: ReadonlySet<string> = new Set([';', '&', '|', '>', '<', '`', '$', '(', ')', '\n', '\r']);

/**
 * 拆分单条命令行为 token 列表；含 shell 操作符或引号未闭合时返回 null。
 * @param command 命令行文本
 * @returns token 列表；不可安全接管时 null
 */
export function tokenizeToolCommandLine(command: string): string[] | null {
	const tokens: string[] = [];
	let current = '';
	let inSingle = false;
	let inDouble = false;
	let hasToken = false;
	for (let index = 0; index < command.length; index += 1) {
		const char = command[index]!;
		// info 单引号内：除结束引号外全部字面保留
		if (inSingle) {
			if (char === "'") {
				inSingle = false;
			} else {
				current += char;
				hasToken = true;
			}
			continue;
		}
		// info 双引号内：仅反斜杠转义下一步
		if (inDouble) {
			if (char === '\\' && index + 1 < command.length) {
				const next = command[index + 1]!;
				if (next === '"' || next === '\\') {
					current += next;
					index += 1;
					hasToken = true;
					continue;
				}
			}
			if (char === '"') {
				inDouble = false;
				continue;
			}
			current += char;
			hasToken = true;
			continue;
		}
		// info 引号外：操作符出现即不可接管
		if (SHELL_OPERATOR_CHARS.has(char)) return null;
		if (char === "'") {
			inSingle = true;
			hasToken = true;
			continue;
		}
		if (char === '"') {
			inDouble = true;
			hasToken = true;
			continue;
		}
		if (char === '\\' && index + 1 < command.length) {
			current += command[index + 1]!;
			index += 1;
			hasToken = true;
			continue;
		}
		if (char === ' ' || char === '\t') {
			if (hasToken) {
				tokens.push(current);
				current = '';
				hasToken = false;
			}
			continue;
		}
		current += char;
		hasToken = true;
	}
	// info 引号未闭合：交回 shell 由其给出诊断
	if (inSingle || inDouble) return null;
	if (hasToken) tokens.push(current);
	return tokens.length > 0 ? tokens : null;
}

/**
 * 识别工具命令行：首 token 必须是挂载命令且为合法命令词。
 * @param command 命令行文本
 * @param state 设备状态
 * @returns 解析结果；非工具命令 null
 */
export function parseToolCommandLine(command: string, state: XdevState): ParsedToolCommandLine | null {
	const tokens = tokenizeToolCommandLine(command);
	if (!tokens || tokens.length === 0) return null;
	const [name, ...argv] = tokens;
	if (name === undefined) return null;
	if (!state.mountedNames.has(name)) return null;
	// info 传输工具/顶层豁免/保留字即使在挂载集内也不得作为命令执行
	if (!isMountableAsToolCommand({ name, loadMode: 'discoverable' })) return null;
	return { name, argv };
}

/** 命令执行记录暂存（toolCallId → 按调用顺序的派发记录） */
const dispatchRecords = new Map<string, ToolCommandDispatch[]>();

/** 记录条数上限（防长会话无界增长；超限清理最早键） */
const DISPATCH_RECORD_KEY_LIMIT = 200;

/**
 * 记录一次命令派发（同一 toolCallId 按调用顺序累积）。
 * @param toolCallId 工具调用 id
 * @param dispatch 派发记录
 */
export function recordToolCommandDispatch(toolCallId: string | undefined, dispatch: ToolCommandDispatch): void {
	if (!toolCallId) return;
	const existing = dispatchRecords.get(toolCallId) ?? [];
	existing.push(dispatch);
	dispatchRecords.set(toolCallId, existing);
	// info 超限清理最早键（Map 插入序）
	if (dispatchRecords.size > DISPATCH_RECORD_KEY_LIMIT) {
		const oldest = dispatchRecords.keys().next().value;
		if (oldest !== undefined) dispatchRecords.delete(oldest);
	}
}

/**
 * 取出并清理某次工具调用的命令派发记录。
 * @param toolCallId 工具调用 id
 * @returns 派发记录列表；无记录空数组
 */
export function takeToolCommandDispatches(toolCallId: string | undefined): ToolCommandDispatch[] {
	if (!toolCallId) return [];
	const records = dispatchRecords.get(toolCallId) ?? [];
	dispatchRecords.delete(toolCallId);
	return records;
}

/**
 * 清空全部命令派发记录（测试隔离用）。
 */
export function clearToolCommandDispatchRecords(): void {
	dispatchRecords.clear();
}

/**
 * 渲染命令目录（system 段广告：命令名 + 一行摘要 + 按需帮助）。
 * @param state 设备状态
 * @returns 目录文本；无挂载命令空串
 */
export function renderToolCommandCatalog(state: XdevState): string {
	// info MCP 设备按 server 分组广告（独立于命令目录），命令目录只列非 MCP 命令，护 system 前缀字节
	const entries = xdevEntries(state).filter(
		(entry) => !entry.name.startsWith('mcp__') && isMountableAsToolCommand({ name: entry.name, loadMode: 'discoverable' }),
	);
	if (entries.length === 0) return '';
	const lines = entries.map((entry) => `- \`${entry.name}\` — ${entry.summary}`);
	return [
		'## 工具命令（bash 内直接调用）',
		...lines,
		'',
		'Run `<tool> --help` before first use; pass arguments as flags or `--json`.',
	].join('\n');
}

/** 命令行执行输入 */
export interface ToolCommandLineInput {
	/** 命令行文本 */
	command: string;
	/** 设备状态 */
	state: XdevState;
	/** 工作目录 */
	cwd: string;
	/** stdin 文本 */
	stdin?: string;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 内层流式更新回调 */
	onUpdate?: (partial: { content?: unknown; details?: unknown; isError?: boolean }) => void;
	/** 工具执行上下文扩展 */
	context?: Record<string, unknown>;
	/** 审批回调 */
	approve?: ToolCommandApprove;
	/** 工具调用 id（执行记录键） */
	toolCallId?: string;
}

/**
 * 识别并执行工具命令行；非工具命令返回 null 交回原 shell。
 * @param input 执行输入
 * @returns 执行输出；非工具命令 null
 */
export async function runToolCommandLine(
	input: ToolCommandLineInput,
): Promise<(ToolCommandRunResult & { name: string }) | null> {
	const parsed = parseToolCommandLine(input.command, input.state);
	if (!parsed) return null;
	const result = await runToolCommand({
		state: input.state,
		name: parsed.name,
		argv: parsed.argv,
		cwd: input.cwd,
		...(input.stdin !== undefined ? { stdin: input.stdin } : {}),
		...(input.signal ? { signal: input.signal } : {}),
		...(input.onUpdate ? { onUpdate: input.onUpdate } : {}),
		...(input.context ? { context: input.context } : {}),
		...(input.approve ? { approve: input.approve } : {}),
	});
	recordToolCommandDispatch(input.toolCallId, result.dispatch);
	return { ...result, name: parsed.name };
}
