/**
 * gitIgnoreRpc — SCM 未跟踪文件「添加到 .gitignore」写通道。
 *
 * 以扩展 action 挂到 gitOpsRegistry，主入口探测上下文后分发；
 * 行为：向仓库根 .gitignore 末尾追加路径（每行一条），已存在整行时跳过。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { wsRelToRepoRel } from './gitCore';
import { asRecord, assertSafeRel, argAt, asString, type GitActionArgs } from './gitActionKit';
import type { GitExtendedActionHandler } from './gitOpsRegistry';

/** .gitignore 文件名 */
const GITIGNORE_NAME = '.gitignore';

/** 读取动作入参选项对象（约定位于 args[0]） */
function optionsOf(args: GitActionArgs): Record<string, unknown> {
	return asRecord(argAt(args, 0));
}

/** 解析入参 rels：收窄为字符串数组并过滤空串 */
function relsOf(opts: Record<string, unknown>): string[] {
	const raw = Array.isArray(opts.rels) ? opts.rels : [];
	return raw.map((value) => asString(value)).filter((rel) => rel.length > 0);
}

/**
 * 追加前转义：反斜杠归一为正斜杠，方括号转义防止 glob 误读。
 * @param rel 仓库相对路径
 */
function escapeGitignoreLine(rel: string): string {
	return rel.replace(/\\/g, '/').replace(/\[/g, '\\[');
}

/**
 * 判断待追加行是否已存在于现有 .gitignore（整行精确匹配，转义形态与原文形态任一命中即跳过）。
 * @param lines 现有内容按行拆分（已 trim）
 * @param line 转义后的待追加行
 * @param rawRel 未转义的原始 rel
 */
function lineExists(lines: readonly string[], line: string, rawRel: string): boolean {
	return lines.includes(line) || lines.includes(rawRel);
}

/**
 * 拼接追加内容：末行非空先补一个换行，再逐条追加（跳过已存在条目）。
 * @param existing 现有文件内容（不存在/为空时为空串）
 * @param escaped 转义后的待追加行
 * @param rawRels 原始 rel（去重判定用）
 */
function buildAppendedContent(
	existing: string,
	escaped: readonly string[],
	rawRels: readonly string[],
): string | null {
	const lines = existing.split(/\r?\n/).map((item) => item.trim());
	const parts: string[] = [];
	for (let i = 0; i < escaped.length; i += 1) {
		if (!lineExists(lines, escaped[i]!, rawRels[i]!)) {
			parts.push(escaped[i]!);
		}
	}
	// info 全部条目均已存在时返回 null 表示无需写入
	if (parts.length === 0) {
		return null;
	}
	const head = existing.length === 0 ? '' : existing.endsWith('\n') ? existing : `${existing}\n`;
	return `${head}${parts.join('\n')}\n`;
}

/** 处理器：校验路径、追加 .gitignore 并返回成功响应 */
const addToGitignore: GitExtendedActionHandler = async (ctx, args) => {
	const rels = relsOf(optionsOf(args));
	// info 无有效入参直接成功（幂等语义，前端无需关心调用前后差异）
	if (rels.length === 0) {
		return { ok: true };
	}
	// info 统一转仓库相对路径：工作区为仓库子目录时 .gitignore 仍以仓库根视角记录
	const repoRels = rels.map((rel) => wsRelToRepoRel(assertSafeRel(rel), ctx.cwd, ctx.topLevel));
	const escaped = repoRels.map(escapeGitignoreLine);
	const ignorePath = path.resolve(ctx.topLevel, GITIGNORE_NAME);
	let existing = '';
	try {
		existing = await fs.readFile(ignorePath, 'utf8');
	} catch {
		// info 文件不存在时从空内容起步（写入即创建）
		existing = '';
	}
	const content = buildAppendedContent(existing, escaped, repoRels);
	if (content === null) {
		return { ok: true };
	}
	await fs.writeFile(ignorePath, content, 'utf8');
	return { ok: true };
};

/** 按域注册的扩展 action 处理器 */
export const gitIgnoreRpcHandlers: Record<string, GitExtendedActionHandler> = {
	'git:addToGitignore': addToGitignore,
};
