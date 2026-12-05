/**
 * shell 命令链保守分析：静态推导目录终态与 errexit 终态。
 *
 * 只沿可确定的分支推进；遇到无法判断是否执行或成功与否的语句时
 * 放弃整条链的推导，避免把推测写进运行轨迹。
 */
import { existsSync, statSync } from 'node:fs';
import * as path from 'node:path';

import { parseChainStatement } from './shellRunTraceChainParseCore';
import type { ShellChainStatement } from './shellRunTraceChainSplitCore';
import { splitShellChainStatements } from './shellRunTraceChainSplitCore';

/** 命令链分析结果 */
export interface ShellChainAnalysis {
	/** 是否可静态确定最终状态 */
	determinable: boolean;
	/** 起始目录（绝对路径） */
	from: string;
	/** 结束时目录（绝对路径；不可确定时等于起始目录） */
	to: string;
	/** 结束时 errexit 是否开启（不可确定时为 false） */
	errexitEnabled: boolean;
	/** 语句条数（单条命令用于退出码校验） */
	statementCount: number;
}

/** 上一条已执行语句的退出状态 */
type ExitState = 'success' | 'failure' | 'unknown';

/** 当前语句的可达性 */
type Reachability = 'run' | 'skip' | 'unknown';

/**
 * 判断当前语句是否会执行。
 * @param separator 语句前分隔符
 * @param lastExit 上一条已执行语句的退出状态
 * @param errexit 当前 errexit 是否开启
 * @returns 可达性
 */
function resolveReachability(
	separator: ShellChainStatement['separator'],
	lastExit: ExitState,
	errexit: boolean,
): Reachability {
	if (separator === null) return 'run';
	if (separator === ';') {
		// info errexit 生效时，前面的未知状态可能导致整条链提前终止
		return lastExit === 'unknown' && errexit ? 'unknown' : 'run';
	}
	if (separator === '&&') {
		if (lastExit === 'success') return 'run';
		if (lastExit === 'failure') return 'skip';
		return 'unknown';
	}
	if (lastExit === 'failure') return 'run';
	if (lastExit === 'success') return 'skip';
	return 'unknown';
}

/**
 * 解析目录目标。
 * @param currentCwd 当前目录
 * @param operand 目录操作数
 * @returns 存在的目录绝对路径；不存在或异常时 null
 */
function resolveDirTarget(currentCwd: string, operand: string): string | null {
	try {
		const target = path.resolve(currentCwd, operand);
		if (!existsSync(target) || !statSync(target).isDirectory()) return null;
		return target;
	} catch {
		return null;
	}
}

/**
 * 安全分析一条命令链的目录与 errexit 终态。
 * @param command 命令文本
 * @param fromCwd 起始工作目录
 * @returns 分析结果；无法切分时 null
 */
export function analyzeShellChain(command: string, fromCwd: string): ShellChainAnalysis | null {
	const statements = splitShellChainStatements(command);
	if (statements === null) return null;
	const from = path.resolve(fromCwd);
	// info 当前工作目录（静态推导）
	let cwd = from;
	// info pushd 目录栈（仅保存可推导的目录）
	const dirStack: string[] = [];
	// info 当前 errexit 状态
	let errexit = false;
	// info 上一条已执行语句的退出状态
	let lastExit: ExitState = 'success';
	// info 是否仍能确定最终状态
	let determinable = true;
	for (let index = 0; index < statements.length; index += 1) {
		const statement = statements[index];
		const reach = resolveReachability(statement.separator, lastExit, errexit);
		if (reach === 'unknown') {
			determinable = false;
			break;
		}
		if (reach === 'skip') continue;
		const parsed = parseChainStatement(statement.text);
		// info 含无法还原操作数的目录语句会污染后续推导，直接放弃整条链
		if (parsed.type === 'unsafe-dir') {
			determinable = false;
			break;
		}
		if (parsed.type === 'set') {
			errexit = parsed.operation.errexit;
			lastExit = 'success';
			continue;
		}
		if (parsed.type === 'other') {
			// info 普通命令的成败无法静态得知，后续条件分支将放弃推导
			lastExit = 'unknown';
			continue;
		}
		const operation = parsed.operation;
		if (operation.kind === 'popd') {
			const previous = dirStack.pop();
			if (previous === undefined) {
				lastExit = 'failure';
			} else {
				cwd = previous;
				lastExit = 'success';
			}
		} else {
			const target = resolveDirTarget(cwd, operation.operand ?? '');
			if (target === null) {
				lastExit = 'failure';
			} else {
				if (operation.kind === 'pushd') dirStack.push(cwd);
				cwd = target;
				lastExit = 'success';
			}
		}
		// info errexit 生效且目录语句失败时，后续语句不再执行
		if (lastExit === 'failure' && errexit) break;
	}
	return {
		determinable,
		from,
		to: cwd,
		errexitEnabled: determinable ? errexit : false,
		statementCount: statements.length,
	};
}
