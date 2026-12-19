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
import { runRgSearch, runRgSearchStreaming, type RgSearchParams, DEFAULT_MAX_FILE_SIZE } from './searchRgCore';
import { createSseEventBatcher } from './sseEventBatcher';
import { buildReplacer, isPathInsideRoot, resolveDirUnderRoot } from './contentSearchCore';
import { readWorkspaceSnapshotV2, buildCurrentFolders } from './workspaceSnapshot';
import { readIdeRootForWindow, readWindowRootEntry, buildFoldersForWindowEntry } from './workspaceWindowRoots';
import {
	ALWAYS_ON_EXCLUDES,
	DEFAULT_FILES_EXCLUDE,
	DEFAULT_SEARCH_EXCLUDE,
	mergeExcludePatterns,
} from './searchExcludeDefaults';
import { MAIN_ROOT_KEY } from '../../types/ide/workspaceFolders';
import {
	readSearchSettingsFromPreferences,
	resolveMaxFileSizeBytes,
	resolveRespectGitIgnore,
} from './searchSettingsCore';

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
	/** 遵循工作区 .gitignore/.ignore（默认开启；仅控制忽略文件层，与排除设置无关） */
	respectGitIgnore?: boolean;
	/** 使用排除设置（面板 exclude / search.exclude / files.exclude 叠加；默认开启；与忽略文件层正交） */
	respectExcludeSettings?: boolean;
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

/** SSE 流式搜索事件：单文件首条命中（新建分组） */
export interface SearchStreamFileStartEvent {
	type: 'file-start';
	rootKey: string;
	rel: string;
	fileName: string;
}

/** SSE 流式搜索事件：单条命中追加（含同文件多条） */
export interface SearchStreamMatchEvent {
	type: 'match';
	rootKey: string;
	rel: string;
	fileName: string;
	match: ContentSearchFileGroup['matches'][number];
}

/** SSE 流式搜索事件：某根搜索完成（根级进度） */
export interface SearchStreamRootDoneEvent {
	type: 'root-done';
	rootKey: string;
}

/** SSE 流式搜索事件：全部完成（终态） */
export interface SearchStreamDoneEvent {
	type: 'done';
	total: number;
	truncated: boolean;
}

/** SSE 流式搜索事件：根级或通道级失败 */
export interface SearchStreamErrorEvent {
	type: 'error';
	rootKey: string;
	message: string;
}

/** SSE 流式搜索事件联合 */
export type SearchStreamEvent =
	| SearchStreamFileStartEvent
	| SearchStreamMatchEvent
	| SearchStreamRootDoneEvent
	| SearchStreamDoneEvent
	| SearchStreamErrorEvent;

/** SSE 事件序列化（`event:` 行承载类型，`data:` 行承载 JSON 载荷） */
function formatSseEvent(event: SearchStreamEvent): string {
	return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** rg 单条命中 → 渲染层匹配结构（col 取首区间起点；区间浅拷贝） */
function toContentMatch(m: import('./searchRgCore').RgSearchMatch): ContentSearchFileGroup['matches'][number] {
	return {
		line: m.line,
		endLine: m.endLine,
		col: m.ranges[0]?.start ?? 0,
		preview: m.preview,
		ranges: m.ranges.map((r) => ({ start: r.start, end: r.end })),
		isContext: m.isContext,
	};
}

/**
 * 组装单根 rg 搜索参数（聚合与流式两条路径共享）。
 * 目录范围解析失败（绝对路径/'..' 穿越）返回 null（该根跳过，不 spawn rg）。
 */
function buildRootRgParams(
	opts: ContentSearchOptions,
	root: { rootKey: string; absPath: string },
): RgSearchParams | null {
	const dir =
		opts.dirScope && opts.dirScope.dirRel
			? resolveDirUnderRoot(root.absPath, opts.dirScope.dirRel)
			: root.absPath;
	// 目录范围守卫：绝对路径/'..' 穿越解析失败时跳过该根（不 spawn rg）
	if (dir === null) {
		return null;
	}
	return {
		directory: dir,
		query: opts.query,
		isRegex: opts.isRegex,
		matchCase: opts.matchCase,
		wholeWord: opts.wholeWord,
		include: opts.include,
		// info 排除来源按「使用排除设置」开关独立生效（与忽略文件层正交）：
		// - 开启：面板 exclude + search.exclude / files.exclude 设置项 + 各自默认排除
		// - 关闭：用户级排除来源全部失效，仅保留 ALWAYS_ON_EXCLUDES 兜底排除，
		//   防止依赖目录 / 版本库元数据随开关关闭涌入结果（与主流编辑器语义一致）
		exclude: opts.respectExcludeSettings !== false
			? mergeExcludePatterns(opts.exclude, opts.searchExclude, DEFAULT_SEARCH_EXCLUDE, opts.filesExclude, DEFAULT_FILES_EXCLUDE)
			: mergeExcludePatterns(ALWAYS_ON_EXCLUDES),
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
}

/** 聚合搜索（非流式回退路径复用）：与 contentSearch action 同语义 */
async function handleAggregateSearch(
	yunaWinId: string,
	opts: ContentSearchOptions,
): Promise<IdeContentSearchResp> {
	if (!opts.query) {
		return { ok: true, groups: [], total: 0, truncated: false, errors: [] };
	}
	const roots = resolveSearchRoots(yunaWinId, opts.rootKeys).filter((r) =>
		opts.dirScope && opts.dirScope.rootKey ? r.rootKey === opts.dirScope?.rootKey : true,
	);
	const groups: ContentSearchFileGroup[] = [];
	const errors: Array<{ rootKey: string; message: string }> = [];
	if (roots.length === 0) {
		errors.push({ rootKey: '', message: 'no-searchable-root' });
		return { ok: true, groups: [], total: 0, truncated: false, errors };
	}
	let total = 0;
	let truncated = false;
	await Promise.all(
		roots.map(async (root) => {
			const params = buildRootRgParams(opts, root);
			if (params === null) {
				return;
			}
			const r = await runRgSearch(params);
			if (r.error) {
				errors.push({ rootKey: root.rootKey, message: r.error });
				return;
			}
			if (r.truncated) {
				truncated = true;
			}
			const byFile = new Map<string, ContentSearchFileGroup>();
			for (const m of r.matches) {
				const rel = path.relative(root.absPath, m.filePath).replace(/\\/g, '/');
				if (rel.startsWith('..')) {
					continue;
				}
				let group = byFile.get(m.filePath);
				if (!group) {
					group = { rootKey: root.rootKey, rel, fileName: path.basename(m.filePath), matches: [] };
					byFile.set(m.filePath, group);
				}
				group.matches.push(toContentMatch(m));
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

/** 宽松收窄为记录对象 */
function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** 组装搜索选项（payload → RgSearchParams 兼容形状） */
function buildOptions(payload: Record<string, unknown>): ContentSearchOptions {
	const raw = payload as unknown as ContentSearchOptions;
	// info 缺省字段回落主进程用户搜索设置（渲染层面板入参优先，主进程兜底同口径）
	const settings = readSearchSettingsFromPreferences();
	const pickBoolean = (value: unknown, fallback: boolean): boolean =>
		typeof value === 'boolean' ? value : fallback;
	return {
		query: String(raw.query ?? ''),
		matchCase: raw.matchCase === true,
		wholeWord: raw.wholeWord === true,
		isRegex: raw.isRegex === true,
		preserveCase: raw.preserveCase === true,
		include: Array.isArray(raw.include) ? raw.include.map(String) : [],
		exclude: Array.isArray(raw.exclude) ? raw.exclude.map(String) : [],
		searchExclude: Array.isArray(raw.searchExclude) ? raw.searchExclude.map(String) : settings.searchExclude,
		filesExclude: Array.isArray(raw.filesExclude) ? raw.filesExclude.map(String) : settings.filesExclude,
		respectGitIgnore: pickBoolean(raw.respectGitIgnore, resolveRespectGitIgnore(settings)),
		respectExcludeSettings: pickBoolean(raw.respectExcludeSettings, settings.respectExcludeSettings),
		respectGlobalIgnore: pickBoolean(raw.respectGlobalIgnore, settings.useGlobalIgnoreFiles),
		respectParentIgnore: pickBoolean(raw.respectParentIgnore, settings.useParentIgnoreFiles),
		followSymlinks: pickBoolean(raw.followSymlinks, settings.followSymlinks),
		smartCase: pickBoolean(raw.smartCase, settings.smartCase),
		encoding:
			typeof raw.encoding === 'string' && raw.encoding.trim()
				? raw.encoding.trim()
				: settings.encoding,
		contextLines: typeof raw.contextLines === 'number' ? raw.contextLines : 0,
		maxFileSize:
			typeof raw.maxFileSize === 'number'
				? raw.maxFileSize
				: resolveMaxFileSizeBytes(settings, DEFAULT_MAX_FILE_SIZE),
		// info 用户选择不限量（null）时保持 undefined，交给 rg 不设上限
		maxResults:
			typeof raw.maxResults === 'number' && raw.maxResults > 0
				? raw.maxResults
				: settings.maxResults === null
					? undefined
					: settings.maxResults,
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
	// info 窗口条目存在时以其为准（身份按条目派生），否则用全局快照
	const folders = entry?.root ? buildFoldersForWindowEntry(snapshot, entry) : buildCurrentFolders(snapshot);
	const all = folders.map((f) => ({ rootKey: f.rootKey, absPath: f.absPath }));
	if (!rootKeys || rootKeys.length === 0) {
		return all;
	}
	return all.filter((f) => rootKeys.includes(f.rootKey));
}

/** /ide/content-search/rpc 入口（SSE 流式 action 直接写 res，返回 void） */
export default async function (props: Props): Promise<IdeContentSearchResp | void> {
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
		return handleAggregateSearch(yunaWinId, opts);
	}

	// info 流式搜索：SSE 增量回传（file-start/match/root-done/done/error），
	// info 命中先到先推；客户端断开（新搜索/关面板）经 res close → AbortController kill rg
	if (action === 'contentSearchStream') {
		const opts = buildOptions(payload);
		const res = props.responseBody as unknown as import('http').ServerResponse;
		// info 非 SSE 可用环境（异常注册路径）回退聚合 JSON，保证功能不中断
		if (!res || typeof (res as { writeHead?: unknown }).writeHead !== 'function') {
			return handleAggregateSearch(yunaWinId, opts);
		}
		res.writeHead(200, {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no',
		});
		const abort = new AbortController();
		res.on('close', () => abort.abort());
		// info 写侧响应语义子集：write 返回背压，drain 解除；兼容测试注入的轻量响应对象
		const drainTarget = res as unknown as {
			once?: (event: string, listener: () => void) => void;
			on: (event: string, listener: () => void) => void;
		};
		const batcher = createSseEventBatcher({
			// info 连接已结束/销毁时不再写（客户端中止后的收尾事件直接丢弃）
			write: (chunk: string) => (res.writableEnded || res.destroyed ? true : res.write(chunk)),
			onDrain: (listener: () => void) => {
				if (typeof drainTarget.once === 'function') {
					drainTarget.once('drain', listener);
				} else {
					drainTarget.on('drain', listener);
				}
			},
		});
		// info 事件先进批量队列（8-16ms 窗口合并写出），终态前统一 flush，避免万级逐条写
		const writeEvent = (event: SearchStreamEvent): void => {
			if (!res.writableEnded && !res.destroyed) {
				batcher.push(formatSseEvent(event));
			}
		};
		if (!opts.query) {
			writeEvent({ type: 'done', total: 0, truncated: false });
			batcher.finish();
			res.end();
			return;
		}
		const roots = resolveSearchRoots(yunaWinId, opts.rootKeys).filter((r) =>
			opts.dirScope && opts.dirScope.rootKey ? r.rootKey === opts.dirScope?.rootKey : true,
		);
		if (roots.length === 0) {
			writeEvent({ type: 'error', rootKey: '', message: 'no-searchable-root' });
			writeEvent({ type: 'done', total: 0, truncated: false });
			batcher.finish();
			res.end();
			return;
		}
		let total = 0;
		let truncated = false;
		await Promise.all(
			roots.map(async (root) => {
				try {
					const params = buildRootRgParams(opts, root);
					// 目录范围解析失败：跳过该根（与聚合路径守卫一致）
					if (params === null) {
						return;
					}
					// info 同根命中按 filePath 归并：file-start 仅在分组首条时发出一次
					const seenFiles = new Set<string>();
					const r = await runRgSearchStreaming(
						params,
						(ev) => {
							if (ev.type === 'match') {
								const m = ev.match;
								const rel = path.relative(root.absPath, m.filePath).replace(/\\/g, '/');
								if (rel.startsWith('..')) {
									return;
								}
								const isFirst = !seenFiles.has(m.filePath);
								if (isFirst) {
									seenFiles.add(m.filePath);
									writeEvent({ type: 'file-start', rootKey: root.rootKey, rel, fileName: path.basename(m.filePath) });
								}
								const match = toContentMatch(m);
								writeEvent({ type: 'match', rootKey: root.rootKey, rel, fileName: path.basename(m.filePath), match });
								if (!m.isContext) {
									total += Math.max(1, m.ranges.length);
								}
								return;
							}
							if (ev.type === 'error') {
								writeEvent({ type: 'error', rootKey: root.rootKey, message: ev.message });
								return;
							}
							// info rg 侧截断（maxResults 裁剪）随 done 事件回传：任一根截断即整体截断
							if (ev.type === 'done' && ev.truncated) {
								truncated = true;
							}
						},
						abort.signal,
					);
					if (r.error) {
						writeEvent({ type: 'error', rootKey: root.rootKey, message: r.error });
					}
				} catch (e) {
					writeEvent({ type: 'error', rootKey: root.rootKey, message: e instanceof Error ? e.message : String(e) });
				}
				writeEvent({ type: 'root-done', rootKey: root.rootKey });
			}),
		);
		// info done 前补一次 truncated 汇总（任一根截断即整体截断）
		writeEvent({ type: 'done', total, truncated });
		// info 终态收口：批量队列强制写出后再 end，避免窗口内剩余事件随连接关闭丢失
		batcher.finish();
		res.end();
		return;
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
