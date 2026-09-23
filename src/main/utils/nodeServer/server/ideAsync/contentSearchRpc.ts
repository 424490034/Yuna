/**
 * contentSearchRpc — 渲染层全文搜索 / 替换 RPC（/ide/content-search/rpc）。
 *
 * - contentSearch：多根（主项目 + 参考项目）逐根 spawn rg（searchRgCore 共享引擎），
 *   返回按根分组的结构化匹配；供搜索面板呈现分组树与替换定位。
 * - contentReplace：仅处理「未打开文件」——主进程按文件读改写（复用 decodeTextBuffer/
 *   encodeTextBuffer 编码保留语义）；已打开文件由渲染层经 Monaco model 替换（undo 保留）。
 */

import path from 'node:path';
import fs from 'node:fs/promises';
import type { LogicFuncProps } from '../../router';
import { decodeTextBuffer, encodeTextBuffer } from '../../../aiRuntime/core/textEncoding';
import { runRgSearch, type RgSearchParams } from './searchRgCore';
import { readWorkspaceSnapshotV2, buildCurrentFolders } from './workspaceSnapshot';
import { readIdeRootForWindow } from './workspaceWindowRoots';
import { MAIN_ROOT_KEY } from '../../types/ide/workspaceFolders';

/** RPC 请求/响应形状 */
export type IdeContentSearchReq = { action?: string; args?: unknown[] };
export type IdeContentSearchResp = { ok: boolean; error?: string; [key: string]: unknown };
type Props = LogicFuncProps<IdeContentSearchReq, IdeContentSearchResp>;

/** 搜索/替换选项（渲染层搜索面板入参） */
export interface ContentSearchOptions {
	query: string;
	matchCase?: boolean;
	wholeWord?: boolean;
	isRegex?: boolean;
	/** 保留大小写替换（按原匹配形态套用替换文本） */
	preserveCase?: boolean;
	include?: string[];
	exclude?: string[];
	respectGitIgnore?: boolean;
	contextLines?: number;
	/** 单根最大匹配条数（默认 500；多根合计上限由此放大） */
	maxResults?: number;
	/** 指定参与搜索的根（缺省 = 主根 + 全部参考根） */
	rootKeys?: string[];
	/** 目录范围（Find in Folder）：{ rootKey, dirRel }（dirRel 空 = 根） */
	dirScope?: { rootKey?: string; dirRel?: string };
}

/** 单文件匹配组 */
export interface ContentSearchFileGroup {
	rootKey: string;
	rel: string;
	fileName: string;
	matches: Array<{
		line: number;
		col: number;
		preview: string;
		/** 行内匹配区间（0-based，渲染高亮与单条替换定位用；上下文行无区间） */
		ranges: Array<{ start: number; end: number }>;
		/** 上下文行（--context 模式；不参与命中计数与替换） */
		isContext?: boolean;
	}>;
}

/** 读取动作入参 */
function argAt(args: unknown[] | undefined, index: number): unknown {
	return Array.isArray(args) ? args[index] : undefined;
}

/** 宽松收窄为记录对象 */
function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** 组装搜索选项（payload → RgSearchParams 兼容形状） */
function buildOptions(payload: Record<string, unknown>): ContentSearchOptions {
	const raw = payload as unknown as ContentSearchOptions;
	return {
		query: String(raw.query ?? ''),
		matchCase: raw.matchCase === true,
		wholeWord: raw.wholeWord === true,
		isRegex: raw.isRegex === true,
		preserveCase: raw.preserveCase === true,
		include: Array.isArray(raw.include) ? raw.include.map(String) : [],
		exclude: Array.isArray(raw.exclude) ? raw.exclude.map(String) : [],
		respectGitIgnore: raw.respectGitIgnore !== false,
		contextLines: typeof raw.contextLines === 'number' ? raw.contextLines : 0,
		maxResults: typeof raw.maxResults === 'number' ? raw.maxResults : 500,
		rootKeys: Array.isArray(raw.rootKeys) ? raw.rootKeys.map(String) : undefined,
		dirScope: raw.dirScope && typeof raw.dirScope === 'object' ? (raw.dirScope as ContentSearchOptions['dirScope']) : undefined,
	};
}

/** 解析待搜索的根集合（主根 + 参考根；rootKeys 指定时按序过滤；失联根由 rg spawn 失败自然跳过） */
function resolveSearchRoots(rootKeys?: string[]): Array<{ rootKey: string; absPath: string }> {
	const snapshot = readWorkspaceSnapshotV2();
	const folders = buildCurrentFolders(snapshot);
	const all = folders.map((f) => ({ rootKey: f.rootKey, absPath: f.absPath }));
	if (!rootKeys || rootKeys.length === 0) {
		return all;
	}
	return all.filter((f) => rootKeys.includes(f.rootKey));
}

/** preserveCase：按原匹配形态套用替换文本（全大写/首字母大写/原样） */
function applyPreserveCase(matched: string, replacement: string): string {
	if (!matched || !replacement) {
		return replacement;
	}
	if (matched.length > 1 && matched === matched.toUpperCase() && matched !== matched.toLowerCase()) {
		return replacement.toUpperCase();
	}
	if (matched[0] === matched[0].toUpperCase() && matched[0] !== matched[0].toLowerCase()) {
		return replacement.charAt(0).toUpperCase() + replacement.slice(1);
	}
	return replacement;
}

/** 正则替换的 replacement 语义（$1 组引用由 String.replace 原生支持） */
function buildReplacer(query: string, opts: ContentSearchOptions): (text: string) => { text: string; count: number } {
	const flags = `g${opts.matchCase ? '' : 'i'}${opts.wholeWord ? '' : ''}`;
	if (opts.isRegex) {
		let re: RegExp;
		try {
			re = new RegExp(query, flags.endsWith('g') ? flags : `${flags}g`);
		} catch {
			return (text) => ({ text, count: 0 });
		}
		const replacement = String((opts as unknown as { replacement?: unknown }).replacement ?? '');
		const preserve = opts.preserveCase === true;
		return (text) => {
			const matches = text.match(new RegExp(re.source, flags.replace('g', '')));
			const count = matches?.length ?? 0;
			// info $1 组引用需对单匹配先做非全局 replace 展开（函数形式不解析 $ 占位）
			const reNonGlobal = new RegExp(re.source, flags.replace('g', ''));
			return {
				text: count > 0
					? text.replace(re, (m) => (preserve ? applyPreserveCase(m, m.replace(reNonGlobal, replacement)) : m.replace(reNonGlobal, replacement)))
					: text,
				count,
			};
		};
	}
	const needle = query;
	const replacement = String((opts as unknown as { replacement?: unknown }).replacement ?? '');
	const preserve = opts.preserveCase === true;
	return (text) => {
		if (!needle) {
			return { text, count: 0 };
		}
		// 文本模式大小写折叠：不区分大小写时按小写 needle 定位逐段替换（保留原文其余部分）
		if (!opts.matchCase) {
			const lowerText = text.toLowerCase();
			const lowerNeedle = needle.toLowerCase();
			let idx = lowerText.indexOf(lowerNeedle);
			if (idx < 0) {
				return { text, count: 0 };
			}
			const parts: string[] = [];
			let count = 0;
			let cursor = 0;
			while (idx >= 0) {
				const matched = text.slice(idx, idx + needle.length);
				parts.push(text.slice(cursor, idx), preserve ? applyPreserveCase(matched, replacement) : replacement);
				count += 1;
				cursor = idx + needle.length;
				idx = lowerText.indexOf(lowerNeedle, cursor);
			}
			parts.push(text.slice(cursor));
			return { text: parts.join(''), count };
		}
		const count = text.split(needle).length - 1;
		return { text: count > 0 ? text.split(needle).join(replacement) : text, count };
	};
}

/** /ide/content-search/rpc 入口 */
export default async function (props: Props): Promise<IdeContentSearchResp> {
	const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
	const action = typeof body.action === 'string' ? body.action : '';
	const args = Array.isArray(body.args) ? body.args : [];
	const yunaWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
	const rootRaw = readIdeRootForWindow(yunaWinId);
	if (!rootRaw) {
		return { ok: false, error: 'no-workspace' };
	}
	const payload = asRecord(argAt(args, 0));

	if (action === 'contentSearch') {
		const opts = buildOptions(payload);
		if (!opts.query) {
			return { ok: true, groups: [], total: 0, truncated: false };
		}
		const roots = resolveSearchRoots(opts.rootKeys).filter((r) =>
			opts.dirScope && opts.dirScope.rootKey ? r.rootKey === opts.dirScope?.rootKey : true,
		);
		const groups: ContentSearchFileGroup[] = [];
		let total = 0;
		let truncated = false;
		await Promise.all(
			roots.map(async (root) => {
				const dir =
					opts.dirScope && opts.dirScope.dirRel
						? path.join(root.absPath, opts.dirScope.dirRel.replace(/\\/g, '/'))
						: root.absPath;
				const params: RgSearchParams = {
					directory: dir,
					query: opts.query,
					isRegex: opts.isRegex,
					matchCase: opts.matchCase,
					wholeWord: opts.wholeWord,
					include: opts.include,
					exclude: opts.exclude,
					respectGitIgnore: opts.respectGitIgnore,
					contextLines: opts.contextLines,
					maxResults: opts.maxResults,
				};
				const r = await runRgSearch(params);
				if (r.error) {
					return;
				}
				if (r.truncated) {
					truncated = true;
				}
				// info rg 输出按文件相邻但不保证聚合：此处按 filePath 归并
				const byFile = new Map<string, ContentSearchFileGroup>();
				for (const m of r.matches) {
					const rel = path.relative(root.absPath, m.filePath).replace(/\\/g, '/');
					if (rel.startsWith('..')) {
						continue;
					}
					let group = byFile.get(m.filePath);
					if (!group) {
						group = {
							rootKey: root.rootKey,
							rel,
							fileName: path.basename(m.filePath),
							matches: [],
						};
						byFile.set(m.filePath, group);
					}
					group.matches.push({
						line: m.line,
						col: m.ranges[0]?.start ?? 0,
						preview: m.preview,
						ranges: m.ranges.map((r) => ({ start: r.start, end: r.end })),
						isContext: m.isContext,
					});
					// info 命中计数不含上下文行
					if (!m.isContext) {
						total += 1;
					}
				}
				for (const group of byFile.values()) {
					groups.push(group);
				}
			}),
		);
		return { ok: true, groups, total, truncated };
	}

	if (action === 'contentReplace') {
		const opts = buildOptions(payload);
		const replacement = String(payload.replacement ?? '');
		const replaceOpts = { ...opts, replacement } as ContentSearchOptions & { replacement: string };
		const replacer = buildReplacer(opts.query, replaceOpts);
		const scopesRaw = Array.isArray(payload.files) ? payload.files : [];
		const files: Array<{ rootKey: string; rel: string; count: number }> = [];
		const roots = resolveSearchRoots(opts.rootKeys);
		for (const scopeRaw of scopesRaw) {
			const scope = asRecord(scopeRaw);
			const rootKey = String(scope.rootKey ?? MAIN_ROOT_KEY);
			const rel = String(scope.rel ?? '').replace(/\\/g, '/');
			const root = roots.find((r) => r.rootKey === rootKey);
			if (!root || !rel) {
				continue;
			}
			const abs = path.resolve(root.absPath, rel);
			if (!abs.startsWith(path.resolve(root.absPath))) {
				continue;
			}
			try {
				const buf = await fs.readFile(abs);
				if (buf.subarray(0, 8000).includes(0)) {
					continue;
				}
				const decoded = decodeTextBuffer(buf);
				const { text, count } = replacer(decoded.text);
				if (count === 0) {
					continue;
				}
				const outBuf =
					decoded.encoding && decoded.encoding.toLowerCase() !== 'utf-8' && decoded.encoding.toLowerCase() !== 'utf8'
						? encodeTextBuffer(text, decoded.encoding)
						: Buffer.from(text, 'utf8');
				await fs.writeFile(abs, outBuf);
				files.push({ rootKey, rel, count });
			} catch {
				// 单文件失败跳过（权限/占用等），不中断批量替换
			}
		}
		return { ok: true, files, total: files.reduce((acc, f) => acc + f.count, 0) };
	}

	return { ok: false, error: `unknown-content-search-action: ${action}` };
}
