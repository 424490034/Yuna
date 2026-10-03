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
import { runRgSearch, type RgSearchParams, DEFAULT_MAX_FILE_SIZE } from './searchRgCore';
import { buildReplacer, isPathInsideRoot, resolveDirUnderRoot } from './contentSearchCore';
import { readWorkspaceSnapshotV2, buildCurrentFolders } from './workspaceSnapshot';
import { readIdeRootForWindow, readWindowRootEntry, buildFoldersForWindowEntry } from './workspaceWindowRoots';
import {
	DEFAULT_FILES_EXCLUDE,
	DEFAULT_MAX_SEARCH_RESULTS,
	DEFAULT_SEARCH_EXCLUDE,
	mergeExcludePatterns,
} from './searchExcludeDefaults';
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
	/** search.exclude 设置项（用户级，glob 列表；与默认排除叠加） */
	searchExclude?: string[];
	/** files.exclude 设置项（用户级，glob 列表；与默认排除叠加） */
	filesExclude?: string[];
	/** 遵循工作区 .gitignore/.ignore（默认开启） */
	respectGitIgnore?: boolean;
	/** 遵循 git 全局忽略文件（默认关闭） */
	respectGlobalIgnore?: boolean;
	/** 遵循父目录忽略文件（默认关闭） */
	respectParentIgnore?: boolean;
	/** 跟随符号链接目录（默认开启） */
	followSymlinks?: boolean;
	/** 智能大小写：查询含大写字母时区分大小写（默认开启） */
	smartCase?: boolean;
	/** 文件编码（规范名，如 gbk / big5 / shift-jis；默认 utf8） */
	encoding?: string;
	contextLines?: number;
	/** 单文件大小上限（字节；缺省 20MB，0 = 不限制） */
	maxFileSize?: number;
	/** 单根最大命中条数（缺省 20000，与主流编辑器一致） */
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
		/** 1-based 结束行（多行匹配时 > line；结果列表据此显示 +N 标记） */
		endLine: number;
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
		searchExclude: Array.isArray(raw.searchExclude) ? raw.searchExclude.map(String) : [],
		filesExclude: Array.isArray(raw.filesExclude) ? raw.filesExclude.map(String) : [],
		respectGitIgnore: raw.respectGitIgnore !== false,
		respectGlobalIgnore: raw.respectGlobalIgnore === true,
		respectParentIgnore: raw.respectParentIgnore === true,
		followSymlinks: raw.followSymlinks !== false,
		smartCase: raw.smartCase !== false,
		encoding: typeof raw.encoding === 'string' && raw.encoding.trim() ? raw.encoding.trim() : 'utf8',
		contextLines: typeof raw.contextLines === 'number' ? raw.contextLines : 0,
		maxFileSize: typeof raw.maxFileSize === 'number' ? raw.maxFileSize : DEFAULT_MAX_FILE_SIZE,
		maxResults: typeof raw.maxResults === 'number' && raw.maxResults > 0 ? raw.maxResults : DEFAULT_MAX_SEARCH_RESULTS,
		rootKeys: Array.isArray(raw.rootKeys) ? raw.rootKeys.map(String) : undefined,
		dirScope: raw.dirScope && typeof raw.dirScope === 'object' ? (raw.dirScope as ContentSearchOptions['dirScope']) : undefined,
	};
}

/**
 * 解析待搜索的根集合（主根 + 参考根；rootKeys 指定时按序过滤）。
 * 优先按调用窗口条目组装（多窗口下各窗口主根可能不同），无窗口条目时回退全局快照。
 */
function resolveSearchRoots(yunaWinId: string, rootKeys?: string[]): Array<{ rootKey: string; absPath: string }> {
	const snapshot = readWorkspaceSnapshotV2();
	const entry = yunaWinId ? readWindowRootEntry(yunaWinId) : undefined;
	// info 窗口条目存在时以其为准（含同根升级跟随），否则用全局快照
	const folders = entry?.root ? buildFoldersForWindowEntry(snapshot, entry) : buildCurrentFolders(snapshot);
	const all = folders.map((f) => ({ rootKey: f.rootKey, absPath: f.absPath }));
	if (!rootKeys || rootKeys.length === 0) {
		return all;
	}
	return all.filter((f) => rootKeys.includes(f.rootKey));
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
			return { ok: true, groups: [], total: 0, truncated: false, errors: [] };
		}
		const roots = resolveSearchRoots(yunaWinId, opts.rootKeys).filter((r) =>
			opts.dirScope && opts.dirScope.rootKey ? r.rootKey === opts.dirScope?.rootKey : true,
		);
		const groups: ContentSearchFileGroup[] = [];
		const errors: Array<{ rootKey: string; message: string }> = [];
		// info 根集合为空（根已失联或目录范围指向不存在的根）必须回传，
		// info 否则渲染层会把「没搜任何目录」误显为「无匹配结果」
		if (roots.length === 0) {
			errors.push({ rootKey: '', message: 'no-searchable-root' });
			return { ok: true, groups: [], total: 0, truncated: false, errors };
		}
		let total = 0;
		let truncated = false;
		await Promise.all(
			roots.map(async (root) => {
				const dir =
					opts.dirScope && opts.dirScope.dirRel
						? resolveDirUnderRoot(root.absPath, opts.dirScope.dirRel)
						: root.absPath;
				// 目录范围守卫：绝对路径/'..' 穿越解析失败时跳过该根（不 spawn rg）
				if (dir === null) {
					return;
				}
				const params: RgSearchParams = {
					directory: dir,
					query: opts.query,
					isRegex: opts.isRegex,
					matchCase: opts.matchCase,
					wholeWord: opts.wholeWord,
					include: opts.include,
					// info 排除来源分两类，随「使用排除设置和忽略文件」开关一起生效：
					// - 面板输入的 exclude（本次搜索）
					// - search.exclude / files.exclude 设置项 + 各自的默认排除
					exclude: opts.respectGitIgnore
						? mergeExcludePatterns(opts.exclude, opts.searchExclude, DEFAULT_SEARCH_EXCLUDE, opts.filesExclude, DEFAULT_FILES_EXCLUDE)
						: (opts.exclude ?? []),
					respectGitIgnore: opts.respectGitIgnore,
					respectGlobalIgnore: opts.respectGlobalIgnore,
					respectParentIgnore: opts.respectParentIgnore,
					followSymlinks: opts.followSymlinks,
					smartCase: opts.smartCase,
					encoding: opts.encoding,
					contextLines: opts.contextLines,
					maxFileSize: opts.maxFileSize,
					maxResults: opts.maxResults,
				};
				const r = await runRgSearch(params);
				if (r.error) {
					// info 错误必须回传：静默丢弃会让整根结果消失且用户无感知
					errors.push({ rootKey: root.rootKey, message: r.error });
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
						endLine: m.endLine,
						col: m.ranges[0]?.start ?? 0,
						preview: m.preview,
						ranges: m.ranges.map((r) => ({ start: r.start, end: r.end })),
						isContext: m.isContext,
					});
					// info 命中计数按行内命中区间数（与 maxResults 口径一致），上下文行不计
					if (!m.isContext) {
						total += Math.max(1, m.ranges.length);
					}
				}
				for (const group of byFile.values()) {
					groups.push(group);
				}
			}),
		);
		return { ok: true, groups, total, truncated, errors };
	}

	if (action === 'contentReplace') {
		const opts = buildOptions(payload);
		const replacement = String(payload.replacement ?? '');
		const replaceOpts = { ...opts, replacement } as ContentSearchOptions & { replacement: string };
		const replacer = buildReplacer(opts.query, replaceOpts);
		const scopesRaw = Array.isArray(payload.files) ? payload.files : [];
		const files: Array<{ rootKey: string; rel: string; count: number }> = [];
		const roots = resolveSearchRoots(yunaWinId, opts.rootKeys);
		for (const scopeRaw of scopesRaw) {
			const scope = asRecord(scopeRaw);
			const rootKey = String(scope.rootKey ?? MAIN_ROOT_KEY);
			const rel = String(scope.rel ?? '').replace(/\\/g, '/');
			const root = roots.find((r) => r.rootKey === rootKey);
			if (!root || !rel) {
				continue;
			}
			// 路径守卫：解析后必须仍在该根内（含 win32 大小写与兄弟前缀判定）
			const rootAbs = path.resolve(root.absPath);
			const abs = path.resolve(rootAbs, rel);
			if (!isPathInsideRoot(rootAbs, abs)) {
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
