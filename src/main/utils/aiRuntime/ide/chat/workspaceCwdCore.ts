/**
 * workspaceCwdCore — 工作目录解析与前导 cd 归一化核心。
 *
 * 解析规则：相对路径基于工作区根；越界（path.relative 判定）拒绝；不存在拒绝；
 * 要求目录时可拒绝文件路径。
 *
 * 归一化：命令形如「cd <单个路径 token> && <其余>」时把目录切换提取为结构化工作目录，
 * 其余命令体交还 shell。提取按字符级扫描完成——引号与转义按 shell 规则解析，
 * 命中终止符（空白、& | ; < > ( )）即判定为「不止一个路径 token」而放弃提取，
 * 路径含 shell 展开字符（$ ` (）时同样放弃。
 */

import { existsSync, statSync } from 'node:fs';
import * as nodePath from 'node:path';

/** 工作目录解析选项 */
export interface WorkspaceCwdOptions {
	/** 是否强制要求目标为目录 */
	requireDirectory?: boolean;
}

/** 解析工作目录：越界/不存在/非目录时抛错；无工作区且未给目录时返回 undefined（继承进程目录） */
export function resolveWorkspaceCwd(
	raw: string | undefined,
	workspaceRoot: string | undefined,
	options: WorkspaceCwdOptions = {},
): string | undefined {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) {
		if (!workspaceRoot) {
			// info 无工作区：不指定目录时继承进程目录（与既有终端工具口径一致）
			return undefined;
		}
		return nodePath.resolve(workspaceRoot);
	}
	const resolved = nodePath.isAbsolute(trimmed)
		? nodePath.resolve(trimmed)
		: (() => {
				if (!workspaceRoot) {
					throw new Error('cwd is relative but no workspace is open.');
				}
				return nodePath.resolve(workspaceRoot, trimmed);
			})();
	if (workspaceRoot) {
		const rel = nodePath.relative(nodePath.resolve(workspaceRoot), resolved);
		// info 越界判定：relative 为 .. 或以 .. 分隔符开头或为绝对路径即逃逸
		// info （目录名形如 `..foo` 合法，不按 `..` 前缀误判）
		const escapes = rel === '..' || rel.startsWith(`..${nodePath.sep}`) || nodePath.isAbsolute(rel);
		if (escapes) {
			throw new Error(`cwd escapes workspace boundary: ${trimmed}`);
		}
	}
	if (!existsSync(resolved)) {
		throw new Error(`cwd does not exist: ${trimmed}`);
	}
	if (options.requireDirectory && !statSync(resolved).isDirectory()) {
		throw new Error(`cwd is not a directory: ${trimmed}`);
	}
	return resolved;
}

/** 前导 cd 归一化结果 */
export interface LeadingCdCwd {
	/** 提取出的目录（字面路径，引号与转义已解析） */
	cwd: string;
	/** 去掉目录切换后的命令体 */
	rest: string;
}

/** 路径 token 的终止符（命中即判定为「不止一个路径 token」） */
const CD_TARGET_TERMINATORS: Record<string, true> = {
	' ': true,
	'\t': true,
	'\n': true,
	'\r': true,
	'&': true,
	'|': true,
	';': true,
	'<': true,
	'>': true,
	'(': true,
	')': true,
};

/**
 * 提取前导 `cd <路径> && ...` / `cd <路径>; ...` 的目录切换。
 *
 * 只在命令以 `cd ` 开头、路径为单个 token、其后是顶层 `&&` 或 `;` 时提取；
 * 其余形态（重定向、多参数、管道、`||`、case 终结符、shell 展开、换行）一律返回 null，
 * 由 shell 自行处理。调用方对 `;` 采用机会式提升：目标目录存在才改写，失败后续跑语义不变。
 *
 * @param command 命令文本
 * @returns 提取结果；不满足条件时为 null
 */
export function extractLeadingCdCwd(command: string): LeadingCdCwd | null {
	const prefix = /^cd[ \t]+/.exec(command);
	if (!prefix) {
		return null;
	}
	let index = prefix[0].length;
	let path = '';
	let inSingle = false;
	let inDouble = false;
	for (; index < command.length; index += 1) {
		const ch = command[index];
		if (inSingle) {
			if (ch === "'") {
				inSingle = false;
				continue;
			}
			path += ch;
			continue;
		}
		if (inDouble) {
			if (ch === '\\' && index + 1 < command.length) {
				const next = command[index + 1];
				// info 行连接跨物理行：交还 shell，不把转义换行折进 cwd 文本
				if (next === '\n' || next === '\r') {
					return null;
				}
				if (next === '"' || next === '\\' || next === '$' || next === '`') {
					path += next;
					index += 1;
					continue;
				}
			}
			if (ch === '"') {
				inDouble = false;
				continue;
			}
			path += ch;
			continue;
		}
		if (ch === "'") {
			inSingle = true;
			continue;
		}
		if (ch === '"') {
			inDouble = true;
			continue;
		}
		if (ch === '\\' && index + 1 < command.length) {
			// info 保持 shell 的续行语义：放弃提取
			if (command[index + 1] === '\n' || command[index + 1] === '\r') {
				return null;
			}
			path += command[index + 1];
			index += 1;
			continue;
		}
		if (CD_TARGET_TERMINATORS[ch]) {
			break;
		}
		path += ch;
	}
	// info 引号未闭合或路径为空：交还 shell
	if (inSingle || inDouble || path.length === 0) {
		return null;
	}
	// info 路径需要 shell 展开时无法经结构化 cwd 解析
	if (/[$`(]/.test(path)) {
		return null;
	}
	while (command[index] === ' ' || command[index] === '\t') {
		index += 1;
	}
	// info 必须是顶层 `&&` 或 `;`（单个 &、||、|、case 终结符 ;; / ;& 或重定向都不提取）
	const andSeparator = command[index] === '&' && command[index + 1] === '&';
	const semiSeparator =
		command[index] === ';' &&
		command[index + 1] !== ';' &&
		command[index + 1] !== '&' &&
		command[index + 1] !== '|';
	if (!andSeparator && !semiSeparator) {
		return null;
	}
	index += andSeparator ? 2 : 1;
	while (command[index] === ' ' || command[index] === '\t') {
		index += 1;
	}
	return { cwd: path, rest: command.slice(index) };
}

/** 有效执行计划（工作目录 + 命令体） */
export interface EffectiveCommandPlan {
	/** 实际执行的工作目录（绝对路径；无工作区且未给目录时为 undefined，继承进程目录） */
	cwd: string | undefined;
	/** 实际执行的命令体 */
	command: string;
}

/**
 * 解析有效执行计划。
 *
 * 规则：显式工作目录参数优先（此时前导 cd 归一化不生效，命令体保持原样）；
 * 未给工作目录时对前导 `cd <路径> &&` / `cd <路径>;` 做兜底归一——仅当目标位于工作区内、
 * 确实是已存在目录且后续还有命令体时才提取并改写，否则命令原样交还 shell
 * （`;` 目标不存在或仅切目录时保持原命令与 shell 语义）。
 *
 * @param input 输入（命令 / 显式工作目录 / 工作区根）
 * @returns 有效执行计划
 */
export function resolveEffectiveCommand(input: {
	command: string;
	cwd?: string;
	workspaceRoot?: string;
}): EffectiveCommandPlan {
	if (input.cwd?.trim()) {
		return {
			cwd: resolveWorkspaceCwd(input.cwd, input.workspaceRoot, { requireDirectory: true }),
			command: input.command,
		};
	}
	const leading = extractLeadingCdCwd(input.command);
	// info 仅切目录且无后续命令（如 `cd x;`）不提升：空命令体会让审批文案拼出 `cd … && `
	// info 且结构化 cwd 已含相对路径，再执行原命令会二次 cd（相对路径叠加）；交还 shell 保持原语义
	if (leading && leading.rest.trim().length > 0) {
		try {
			const candidate = resolveWorkspaceCwd(leading.cwd, input.workspaceRoot, {
				requireDirectory: true,
			});
			if (candidate) {
				return { cwd: candidate, command: leading.rest };
			}
		} catch {
			// info 目标越界或不存在：保持命令原样交还 shell（保留多根工作区按绝对路径进入参考项目的能力）
		}
	}
	return {
		cwd: resolveWorkspaceCwd(undefined, input.workspaceRoot),
		command: input.command,
	};
}
