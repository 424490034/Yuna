import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readSearchSettings, toMaxFileSizeBytes } from '../utils/searchSettings';
import { runSearchStream, type SearchStreamEvent } from '../utils/searchStreamClient';

/** 单条匹配（与主进程 ContentSearchFileGroup 契约一致） */
export interface ContentSearchMatch {
	line: number;
	/** 1-based 结束行（多行匹配时 > line；结果列表据此显示 +N 标记） */
	endLine: number;
	col: number;
	preview: string;
	ranges: Array<{ start: number; end: number }>;
	/** 上下文行（--context 展开模式；不参与命中计数与替换） */
	isContext?: boolean;
}

/** 单文件匹配组 */
export interface ContentSearchFileGroup {
	rootKey: string;
	rel: string;
	fileName: string;
	matches: ContentSearchMatch[];
}

/** 搜索开关与输入集合 */
export interface ContentSearchInputs {
	query: string;
	replacement: string;
	matchCase: boolean;
	wholeWord: boolean;
	isRegex: boolean;
	include: string;
	exclude: string;
	respectGitIgnore: boolean;
	/** 使用排除设置（面板开关；与设置页 respectExcludeSettings 取交集后作为 exclude 层入参） */
	respectExcludeSettings: boolean;
	/** 上下文行数（0 = 关闭展开；2 = 命中前后 2 行） */
	contextLines: number;
}

/** 目录搜索范围（Find in Folder；null = 全工作区） */
export interface FindScope {
	rootKey: string;
	dirRel: string;
}

/** 单根搜索失败信息（主进程回传，用于面板提示而非静默丢结果） */
export interface ContentSearchError {
	rootKey: string;
	message: string;
}

/** 防抖时长（ms） */
const SEARCH_DEBOUNCE_MS = 300;

/** 流式结果累积器：事件 → 分组增量合并（同文件命中聚合到既有分组） */
class GroupAccumulator {
	private groupMap = new Map<string, ContentSearchFileGroup>();
	/** 分组顺序（首条命中到达顺序；渲染顺序稳定） */
	private order: string[] = [];

	/** 消费一条流式事件（file-start/match 增量；其余事件由调用方处理） */
	applyMatch(rootKey: string, rel: string, fileName: string, match: ContentSearchMatch): void {
		const key = `${rootKey}\u0000${rel}`;
		let group = this.groupMap.get(key);
		if (!group) {
			group = { rootKey, rel, fileName, matches: [] };
			this.groupMap.set(key, group);
			this.order.push(key);
		}
		group.matches.push(match);
	}

	/** 导出分组快照（按首条命中顺序） */
	snapshot(): ContentSearchFileGroup[] {
		return this.order.flatMap((k) => {
			const g = this.groupMap.get(k);
			return g ? [{ rootKey: g.rootKey, rel: g.rel, fileName: g.fileName, matches: [...g.matches] }] : [];
		});
	}
}

/**
 * 全文搜索状态机（流式版）：输入 → 300ms 防抖 → SSE 增量接收 → 分组先到先渲染。
 * 取消语义：新搜索发起/输入变化时 abort 上一次请求，主进程 kill rg 进程组（不残留扫描）。
 * 正则非法即时校验（不入 RPC）；空查询直接清空结果；
 * 搜索发起时经 onRecord 记录历史（query/include/exclude）。
 */
export function useContentSearch(params: {
	shell: Shell | undefined;
	inputs: ContentSearchInputs;
	/** 目录范围（null 表示全工作区全部根） */
	findScope: FindScope | null;
	/** 搜索发起回调（非空查询时调用；历史记录用） */
	onRecord?: (kind: 'query' | 'include' | 'exclude', value: string) => void;
}) {
	const { shell, inputs, findScope, onRecord } = params;
	const [groups, setGroups] = useState<ContentSearchFileGroup[]>([]);
	const [total, setTotal] = useState(0);
	const [truncated, setTruncated] = useState(false);
	const [searching, setSearching] = useState(false);
	const [regexError, setRegexError] = useState<string | null>(null);
	const [errors, setErrors] = useState<ContentSearchError[]>([]);
	// info search.showLineNumbers：结果行号列（随搜索读取，设置页改动即时生效）
	const [showLineNumbers, setShowLineNumbers] = useState(() => readSearchSettings().showLineNumbers);
	// 搜索请求序号：仅采纳最后一次请求结果（防抖竞态兜底）
	const runIdRef = useRef(0);
	// 上一次流式请求的取消控制器（新搜索/清理时 abort → 主进程 kill rg）
	const abortRef = useRef<AbortController | null>(null);
	// 手动重搜序号（替换后刷新结果）
	const [refreshKey, setRefreshKey] = useState(0);
	/** 手动触发一次重新搜索（替换完成后刷新匹配） */
	const rerun = useCallback(() => setRefreshKey((k) => k + 1), []);

	/** glob 输入解析（空白或逗号分隔多规则） */
	const parseGlobs = useCallback((raw: string): string[] => raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean), []);

	/** 正则即时校验（非法时标记错误且不发起搜索） */
	useEffect(() => {
		if (!inputs.isRegex || !inputs.query) {
			setRegexError(null);
			return;
		}
		try {
			new RegExp(inputs.query, inputs.matchCase ? '' : 'i');
			setRegexError(null);
		} catch (e) {
			setRegexError(e instanceof Error ? e.message : String(e));
		}
	}, [inputs.isRegex, inputs.query, inputs.matchCase]);

	/** 防抖执行流式搜索 */
	useEffect(() => {
		const q = inputs.query.trim();
		// info 输入变化/清理：取消上一次流式请求（主进程 rg 进程组同步 kill）
		abortRef.current?.abort();
		abortRef.current = null;
		if (!shell || !q || regexError) {
			runIdRef.current += 1;
			setGroups([]);
			setTotal(0);
			setTruncated(false);
			setSearching(false);
			setErrors([]);
			return;
		}
		const runId = ++runIdRef.current;
		setSearching(true);
		// info 展示类设置（行号列）随每次搜索一起读取：设置页改动对下一次搜索即时生效
		setShowLineNumbers(readSearchSettings().showLineNumbers);
		// info 搜索发起即记录历史（防抖落地后一次）
		onRecord?.('query', q);
		if (inputs.include.trim()) {
			onRecord?.('include', inputs.include.trim());
		}
		if (inputs.exclude.trim()) {
			onRecord?.('exclude', inputs.exclude.trim());
		}
		const abort = new AbortController();
		abortRef.current = abort;
		const timer = window.setTimeout(() => {
			// info 节流定时器提升到 try 外声明（catch 清理需要同层作用域）
			let flushTimer = 0;
			void (async () => {
				try {
					// info 设置在每次搜索发起时读取：设置页改动立即对下一次搜索生效
					const settings = readSearchSettings();
					const maxFileSize = toMaxFileSizeBytes(settings.maxFileSizeMb);
					// info 流式累积器：命中事件先到先合并，节流批量 set 触发渲染
					const acc = new GroupAccumulator();
					const errorsAcc: ContentSearchError[] = [];
					let doneTotal = 0;
					let doneTruncated = false;
					let sawDone = false;
					// info 流式期间实时计数（done 终态会用主进程权威值覆盖）
					let runningTotal = 0;
					// info 渲染节流：高频命中事件按帧批量提交（16ms 窗口），避免万级命中逐条 set 卡渲染
					let dirty = false;
					const flush = (): void => {
						if (!dirty || abort.signal.aborted) {
							return;
						}
						dirty = false;
						if (runId !== runIdRef.current) {
							return;
						}
						setGroups(acc.snapshot());
						setTotal(runningTotal);
						setErrors([...errorsAcc]);
					};
					flushTimer = window.setInterval(flush, 16);
					const handleEvent = (event: SearchStreamEvent): void => {
						if (runId !== runIdRef.current) {
							return;
						}
						if (event.type === 'match') {
							acc.applyMatch(event.rootKey, event.rel, event.fileName, event.match);
							if (!event.match.isContext) {
								runningTotal += Math.max(1, event.match.ranges.length);
							}
							dirty = true;
							return;
						}
						if (event.type === 'error') {
							errorsAcc.push({ rootKey: event.rootKey, message: event.message });
							dirty = true;
							return;
						}
						if (event.type === 'done') {
							sawDone = true;
							doneTotal = event.total;
							doneTruncated = event.truncated;
						}
					};
					await runSearchStream(
						{
							query: q,
							matchCase: inputs.matchCase,
							wholeWord: inputs.wholeWord,
							isRegex: inputs.isRegex,
							include: parseGlobs(inputs.include),
							exclude: parseGlobs(inputs.exclude),
							searchExclude: settings.searchExclude,
							filesExclude: settings.filesExclude,
							// info 面板开关与设置项取交集（与主流编辑器语义一致）：
							// - 忽略文件层：面板 respectGitIgnore && 设置 useIgnoreFiles
							// - 排除设置层：面板 respectExcludeSettings && 设置 respectExcludeSettings
							respectGitIgnore: inputs.respectGitIgnore && settings.useIgnoreFiles,
							respectExcludeSettings: inputs.respectExcludeSettings && settings.respectExcludeSettings,
							respectGlobalIgnore: settings.useGlobalIgnoreFiles,
							respectParentIgnore: settings.useParentIgnoreFiles,
							followSymlinks: settings.followSymlinks,
							smartCase: settings.smartCase,
							encoding: settings.encoding,
							contextLines: inputs.contextLines,
							...(maxFileSize ? { maxFileSize } : {}),
							// info null = 不限量；主进程在缺省时兜底为 20000
							...(settings.maxResults ? { maxResults: settings.maxResults } : {}),
							...(findScope
								? { dirScope: { rootKey: findScope.rootKey, dirRel: findScope.dirRel } }
								: {}),
						},
						handleEvent,
						abort.signal,
					);
					window.clearInterval(flushTimer);
					if (runId !== runIdRef.current) {
						return;
					}
					flush();
					// info 无 done 终态（连接中断）：通道级错误呈现，避免与「无匹配」混淆
					if (!sawDone && !abort.signal.aborted) {
						setErrors((prev) => [...prev, { rootKey: '', message: 'search-rpc-failed' }]);
					}
					setGroups(acc.snapshot());
					// info done.total 是主进程权威计数（含截断裁剪口径）；连接中断时保留流式已收到的计数
					if (sawDone) {
						setTotal(doneTotal);
						setTruncated(doneTruncated);
					} else {
						setTotal(runningTotal);
						setTruncated(false);
					}
					setErrors([...errorsAcc]);
					setSearching(false);
				} catch (e) {
					window.clearInterval(flushTimer);
					if (runId !== runIdRef.current) {
						return;
					}
					// info 主动取消（新搜索/清理）不是错误：状态由新搜索接管
					if (abort.signal.aborted) {
						return;
					}
					// info 请求异常同样要呈现原因（静默清空会被误读为「无匹配」）
					setGroups([]);
					setTotal(0);
					setTruncated(false);
					setSearching(false);
					setErrors([{ rootKey: '', message: e instanceof Error ? e.message : 'search-rpc-failed' }]);
				}
			})();
		}, SEARCH_DEBOUNCE_MS);
		return () => {
			window.clearTimeout(timer);
			// info 卸载/依赖变化：中止流式请求（fetch abort → 主进程 res close → kill rg）
			abort.abort();
		};
	}, [shell, inputs, findScope, regexError, parseGlobs, refreshKey, onRecord]);

	return useMemo(
		() => ({ groups, total, truncated, searching, regexError, errors, showLineNumbers, rerun }),
		[groups, total, truncated, searching, regexError, errors, showLineNumbers, rerun],
	);
}

/** yunaShell API 类型（与渲染层 Window['yunaShell'] 一致） */
type Shell = NonNullable<Window['yunaShell']>;
