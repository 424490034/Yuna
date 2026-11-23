/**
 * 内建命令共享工具：路径解析、错误描述与输入读取。
 */
import { readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';

/** 已解析的输入块 */
export interface ResolvedInput {
	/** 展示名（文件操作数或 -） */
	label: string;
	/** 原始字节 */
	buffer: Buffer;
}

/** 输入读取结果 */
export interface ResolvedInputs {
	/** 成功读取的输入 */
	inputs: ResolvedInput[];
	/** 读取失败信息（已含命令名前缀） */
	errors: string[];
}

/** 输入读取参数 */
export interface ReadInputsOptions {
	/** 文件操作数；为空时读取标准输入 */
	files: readonly string[];
	/** 工作目录 */
	cwd: string;
	/** 标准输入文本 */
	stdin: string;
	/** 命令名（错误信息前缀） */
	command: string;
}

/**
 * 把相对路径按工作目录解析。
 * @param cwd 工作目录
 * @param target 目标路径
 * @returns 绝对路径
 */
export function resolveCwdPath(cwd: string, target: string): string {
	return path.isAbsolute(target) ? target : path.join(cwd, target);
}

/**
 * 提取 Node 错误码。
 * @param error 捕获值
 * @returns 错误码；非错误对象返回 undefined
 */
export function errorCode(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
	const code = (error as { code?: unknown }).code;
	return typeof code === 'string' ? code : undefined;
}

/**
 * 把文件系统错误翻译为简短英文消息（与系统命令风格一致）。
 * @param error 捕获值
 * @returns 错误描述
 */
export function describeFsError(error: unknown): string {
	const code = errorCode(error);
	if (code === 'ENOENT') return 'No such file or directory';
	if (code === 'EISDIR') return 'Is a directory';
	if (code === 'ENOTDIR') return 'Not a directory';
	if (code === 'EACCES' || code === 'EPERM') return 'Permission denied';
	if (code === 'ENAMETOOLONG') return 'File name too long';
	return 'Input/output error';
}

/**
 * 把错误列表拼为标准错误文本。
 * @param errors 错误列表
 * @returns 每行一条并以换行结尾；空列表为空串
 */
export function joinStderr(errors: readonly string[]): string {
	return errors.length > 0 ? `${errors.join('\n')}\n` : '';
}

/**
 * 按文件操作数读取输入；操作数 - 或空列表读取标准输入。
 * @param options 读取参数
 * @returns 输入块与错误
 */
export function readInputBuffers(options: ReadInputsOptions): ResolvedInputs {
	const files = options.files.length > 0 ? options.files : ['-'];
	const inputs: ResolvedInput[] = [];
	const errors: string[] = [];
	// info 标准输入只读取一次，后续 - 复用同一份内容
	let stdinBuffer: Buffer | null = null;
	for (const file of files) {
		if (file === '-') {
			if (stdinBuffer === null) stdinBuffer = Buffer.from(options.stdin, 'utf8');
			inputs.push({ label: '-', buffer: stdinBuffer });
			continue;
		}
		try {
			const fullPath = resolveCwdPath(options.cwd, file);
			if (statSync(fullPath).isDirectory()) {
				errors.push(`${options.command}: ${file}: Is a directory`);
				continue;
			}
			inputs.push({ label: file, buffer: readFileSync(fullPath) });
		} catch (error) {
			errors.push(`${options.command}: ${file}: ${describeFsError(error)}`);
		}
	}
	return { inputs, errors };
}
