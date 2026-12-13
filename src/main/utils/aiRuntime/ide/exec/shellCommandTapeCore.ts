/**
 * shell 命令 tape：把受跟踪的 shell 命令分解结果映射为带状态、起止与慢调用标记的步骤。
 *
 * 数据来源与局限（下游执行层没有逐程序运行轨迹）：
 * - 程序名与源码行来自对真实命令文本的静态切分，不是虚构数据；
 * - 只有一个程序时，整体起止与状态可归因，据此得到真实耗时与慢调用标记；
 * - 多程序链缺少逐程序的起止边界，只标注整链成败，不编造逐程序计时。
 */
import type { ShellCommandProgram } from './shellCommandSplitCore';
import { decomposeShellCommandPrograms } from './shellCommandSplitCore';

/** 步骤状态：运行中 / 成功 / 失败 / 无法逐程序归因 */
export type ShellCommandState = 'run' | 'ok' | 'err' | 'unknown';

/** 一个被分解出的程序步骤 */
export interface ShellCommandEntry {
	/** 程序名（首个字面量词的末段）；首词含引号/展开/通配时为 undefined */
	name?: string;
	/** 单行源码预览（压平空白并截断） */
	label: string;
	/** 起始毫秒（仅单程序可归因时给出） */
	t0?: number;
	/** 结束毫秒（仅单程序结算后可归因时给出） */
	t1?: number;
	/** 步骤状态 */
	state: ShellCommandState;
	/** 是否达到慢调用阈值（仅可归因的时长参与判定） */
	slow?: true;
}

/** 步骤展示语义：当前执行 / 入口 / 最后完成 */
export type ShellCommandStepKind = 'current' | 'entry' | 'last';

/** 后台任务状态（与快照来源保持一致） */
export type ShellCommandJobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

/** 分解结果 */
export interface ShellCommandTape {
	/** 程序步骤（按出现顺序） */
	entries: ShellCommandEntry[];
	/** 展示用步骤文案（程序名或首行源码） */
	step?: string;
	/** 步骤语义 */
	stepKind?: ShellCommandStepKind;
}

/** 构造 tape 的输入（全部取自受跟踪任务的真实字段） */
export interface BuildShellCommandTapeInput {
	/** 真实命令文本（缺省回退到任务标签） */
	command: string | undefined;
	/** 任务状态 */
	status: ShellCommandJobStatus;
	/** 任务起始毫秒 */
	startTime: number;
	/** 任务结算毫秒（运行中缺省） */
	endTime?: number;
	/** 当前毫秒（测试注入；缺省取系统时间） */
	now?: number;
}

/** 构造任务 tape 字段的输入（受跟踪任务的可复命名字段） */
export interface ShellJobTapeSource {
	/** 任务类型（仅 bash 参与程序分解） */
	type: string;
	/** 任务状态 */
	status: ShellCommandJobStatus;
	/** 完整命令文本（缺省回退标签） */
	commandText?: string;
	/** 任务标签（命令摘要） */
	label: string;
	/** 任务起始毫秒 */
	startTime: number;
	/** 任务结算毫秒（运行中缺省） */
	endTime?: number;
}

/** 可直接并入任务快照的 tape 字段 */
export interface ShellJobTapeFields {
	/** 程序步骤 */
	commands?: ShellCommandEntry[];
	/** 展示用步骤文案 */
	step?: string;
	/** 步骤语义 */
	stepKind?: ShellCommandStepKind;
}

/** 慢调用阈值（毫秒） */
export const SHELL_COMMAND_SLOW_MS = 5_000;

/**
 * 从程序步骤构造展示用 step 文案。
 * @param entry 目标步骤
 * @returns 程序名或源码首行
 */
function stepText(entry: ShellCommandProgram): string {
	return entry.name ?? entry.label;
}

/**
 * 由受跟踪任务构造 shell 命令 tape。
 * @param input tape 输入
 * @returns 分解结果
 */
export function buildShellCommandTape(input: BuildShellCommandTapeInput): ShellCommandTape {
	const programs = decomposeShellCommandPrograms(input.command);
	if (programs.length === 0) return { entries: [] };
	const now = input.now ?? Date.now();
	// info 单程序：整体起止与状态可归因，得到真实耗时与慢调用判定
	if (programs.length === 1) {
		const [program] = programs;
		const state: ShellCommandState =
			input.status === 'running'
				? 'run'
				: input.status === 'completed'
					? 'ok'
					: input.status === 'failed'
						? 'err'
						: 'unknown';
		const t0 = input.startTime;
		const t1 = input.status === 'running' ? undefined : (input.endTime ?? now);
		const elapsed = Math.max(0, (t1 ?? now) - t0);
		const entry: ShellCommandEntry = {
			...program,
			t0,
			...(t1 !== undefined ? { t1 } : {}),
			state,
			...(elapsed >= SHELL_COMMAND_SLOW_MS ? { slow: true } : {}),
		};
		return {
			entries: [entry],
			step: stepText(program),
			stepKind: input.status === 'running' ? 'current' : 'last',
		};
	}
	// info 多程序链：整链成败可归因，逐程序起止不可归因，故只标注整体状态
	const settledOk = input.status === 'completed';
	const entries: ShellCommandEntry[] = programs.map((program) => ({
		...program,
		state: settledOk ? 'ok' : 'unknown',
	}));
	// info 运行中给出入口程序，已结算给出最后程序
	const running = input.status === 'running';
	const stepEntry = running ? programs[0] : programs[programs.length - 1];
	return {
		entries,
		step: stepText(stepEntry),
		stepKind: running ? 'entry' : 'last',
	};
}

/**
 * 为非 bash 任务返回空字段，为 bash 任务分解并返回可并入快照的 tape 字段。
 * @param source 受跟踪任务字段
 * @param now 当前毫秒
 * @returns 可并入快照的 tape 字段
 */
export function buildShellJobTapeFields(
	source: ShellJobTapeSource,
	now = Date.now(),
): ShellJobTapeFields {
	if (source.type !== 'bash') return {};
	const tape = buildShellCommandTape({
		command: source.commandText ?? source.label,
		status: source.status,
		startTime: source.startTime,
		...(source.endTime !== undefined ? { endTime: source.endTime } : {}),
		now,
	});
	if (tape.entries.length === 0) return {};
	return {
		commands: tape.entries,
		...(tape.step ? { step: tape.step } : {}),
		...(tape.stepKind ? { stepKind: tape.stepKind } : {}),
	};
}
