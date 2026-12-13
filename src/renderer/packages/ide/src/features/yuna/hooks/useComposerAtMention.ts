import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultT, useI18nOptional } from '../i18n';
import {
	buildStaticAtMenuItems,
	buildModelAtMenuItems,
	buildModelSuffixMenuItems,
	resolveModelMentionSuffixQuery,
	buildFileRootMenuItems,
	buildFileDirMenuItems,
	buildBrowserTabMenuItems,
	filterAtMenuItems,
	getAtMentionRange,
	parentDirRel,
	parseBrowserTabInfo,
	resolveAtMenuArrowNav,
	STATIC_MENTION_DEFS,
	type AtMenuViewLevel,
	type AtMenuItem,
	type BrowserTabSummary,
	type ModelAtMenuSource,
	knowledgeBasesToMenuItems,
	knowledgeItemsToMenuItems,
} from '../utils/composerAtMention';
import type { DirEntry } from '../explorer/types';
import { MAIN_ROOT_KEY, type YunaFolder } from '../utils/workspaceFolders';
import {
	useKnowledgeBaseList,
	useKnowledgeItemSearch,
} from '../apis/knowledgeBase';
import type { WorkspaceFileSearchItem, WorkspaceFileSearchResult } from '../hooks/useWorkspaceManager';
import { newSegmentId, type ComposerSegment } from '../utils/composerSegments';
import { snapshotDomRect, type CaretRectSnapshot } from '../utils/caretRectSnapshot';
import {
	applyFileChipFromAtMention,
	applyFolderChipFromAtMention,
	applyKnowledgeBaseChipFromAtMention,
	applyKnowledgeItemChipFromAtMention,
	applyModelMentionChipFromAtMention,
	applyStaticTagInsert,
	insertKnowledgeBaseChipAtEnd,
	removeKnowledgeBaseChip,
	applyStaticMentionInsert,
	getCaretRectFromRichRoot,
	readSegmentsFromRoot,
	textBeforeCaretForAt,
	type FileChipDomHandlers,
} from '../utils/composerRichDom';

export type AtComposerSlot = 'hero' | 'bottom' | 'inline';

/** 与 claude-code 统一建议量级接近：控制菜单高度与主进程 top-K */
const AT_MENU_FILE_RESULTS_LIMIT = 15;
const AT_MENU_SEARCH_DEBOUNCE_MS = 50;

/** 知识库子视图状态：bases=库列表 / items=某库文档列表 */
type AtKnowledgeView = { kind: 'bases' } | { kind: 'items'; baseId: number; baseName: string };

/** 文件树视图状态：roots=项目列表 / dir=目录 / search=项目内搜索结果 */
type AtFileView =
	| { kind: 'roots' }
	| { kind: 'dir'; rootKey: string; rootName: string; rel: string }
	| { kind: 'search'; rootKey: string; rootName: string; rel: string };

/** 目录条目缓存（含截断信息） */
type AtFileDirData = { entries: DirEntry[]; truncated: boolean; total: number };

type RichRefs = {
	hero: React.RefObject<HTMLDivElement | null>;
	bottom: React.RefObject<HTMLDivElement | null>;
	inline: React.RefObject<HTMLDivElement | null>;
};

function makeFileAtMenuItem(slash: string): AtMenuItem {
	const base = slash.split('/').pop() || slash;
	return {
		id: `ws:${slash}`,
		label: base,
		subtitle: slash,
		insertText: `@${slash}`,
		icon: 'file' as const,
	};
}

export function useComposerAtMention(
	getSegmentsSetter: (slot: AtComposerSlot) => React.Dispatch<React.SetStateAction<ComposerSegment[]>>,
	richRefs: RichRefs,
	opts: {
		gitChangedPaths: string[];
		currentThreadTitle: string;
		workspaceOpen: boolean;
		/** 按需搜索工作区文件（IPC，主进程侧过滤） */
		searchFiles: (query: string, gitChangedPaths: string[], limit?: number) => Promise<WorkspaceFileSearchResult>;
		onFileChipPreview: (relPath: string) => void;
		/** 知识库 chip 删除回调（用于同步 + 菜单选中集合） */
		onKnowledgeChipRemove?: (kind: 'base' | 'item', id: string) => void;
		/** @ 选中整库后回调（同步 + 菜单选中集合） */
		onKnowledgeBaseChipAdd?: (baseId: number) => void;
		/** 主进程首次索引扫描完成时递增，用于菜单打开期间重跑当前 query */
		fileIndexReadyTick?: number;
		/** 当前布局模式：agent 优先展示近期 git 改动文件；editor 优先展示左侧预览文件 */
		layoutMode?: 'agent' | 'editor';
		/** editor 布局下左侧当前预览的文件（相对路径） */
		editorPreviewFile?: string;
		/** 电脑操作开关（开启时 @ 菜单提供「电脑操作」提及项） */
		computerEnabled?: boolean;
		/** 外置浏览器引擎开关（开启时 @Browser 跳过内置浏览器查询，仅提示模型走外置浏览器） */
		browserExternal?: boolean;
		/** 模型与角色补全数据源（AH4；模型条目 + 辅助角色分配，缺省不提供模型分类） */
		modelMenuSource?: ModelAtMenuSource;
		/** 工作区根列表（主项目 + 参考项目；文件树入口使用） */
		folders?: readonly YunaFolder[];
		/** 根列表版本号（变化时校验当前文件树根是否仍存在） */
		foldersVersion?: number;
		/** 按根读取目录条目（文件树逐级浏览） */
		listDir?: (rootKey: string, rel: string) => Promise<AtFileDirData | null>;
		/** 在当前项目内做文件名搜索（文件树「在整个项目中搜索」行） */
		searchFilesInRoot?: (query: string, rootKey: string, limit?: number) => Promise<WorkspaceFileSearchItem[]>;
	}
) {
	const atSlotRef = useRef<AtComposerSlot>('bottom');
	const [atOpen, setAtOpen] = useState(false);
	const [atQuery, setAtQuery] = useState('');
	const [atHighlight, setAtHighlight] = useState(0);
	const [atCaretRect, setAtCaretRect] = useState<CaretRectSnapshot | null>(null);
	/** 上一次 sync 时的 @ 查询词；用于避免 keyup→sync 时误把方向键选中的项重置回第一项 */
	const lastSyncedAtQueryRef = useRef<string | null>(null);
	// info i18n：Provider 缺席（测试/早期挂载）时回退中文快照，键驱动三处知识库文案
	const { t: tOptional } = useI18nOptional() ?? { t: defaultT };
	const t = tOptional;

	// ── 知识库子视图（@ 菜单三级导航：库列表 → 文档列表）──────────────────
	const [atKnowledgeView, setAtKnowledgeView] = useState<AtKnowledgeView | null>(null);
	const [kbItems, setKbItems] = useState<AtMenuItem[]>([]);
	const [kbLoading, setKbLoading] = useState(false);
	// ── 模型子视图（入口行下钻 → 模型/角色列表）──────────────
	const [atModelView, setAtModelView] = useState(false);
	// ── 内置浏览器页面子视图（Browser 根项下钻 → 已打开标签页）──────────────
	const [atBrowserView, setAtBrowserView] = useState(false);
	/** 内置浏览器当前已打开标签页（菜单打开时预取；空数组=未打开页面） */
	const [browserTabs, setBrowserTabs] = useState<BrowserTabSummary[]>([]);
	/** 标签页是否已加载完成（用于副标题区分「未打开页面」与「加载中」） */
	const [browserTabsLoaded, setBrowserTabsLoaded] = useState(false);
	/** 标签页预取请求序号（防止旧回执覆盖新状态） */
	const browserTabsSeqRef = useRef(0);
	// ── 文件树视图（Files & Folders → 项目根 → 目录逐级）──────────────
	const [atFileView, setAtFileView] = useState<AtFileView | null>(null);
	const [fileEntries, setFileEntries] = useState<DirEntry[]>([]);
	const [fileLoading, setFileLoading] = useState(false);
	const [fileError, setFileError] = useState<string | null>(null);
	const [fileTruncated, setFileTruncated] = useState(false);
	const [fileTotal, setFileTotal] = useState(0);
	const [fileSearchItems, setFileSearchItems] = useState<AtMenuItem[]>([]);
	const [fileSearchLoading, setFileSearchLoading] = useState(false);
	/** 目录缓存：key=rootKey\0rel（关闭菜单即清空） */
	const fileCacheRef = useRef<Map<string, AtFileDirData>>(new Map());
	/** 目录请求序号：防止快速切换时旧结果覆盖新目录 */
	const fileFetchSeqRef = useRef(0);
	/** 搜索请求序号：防止快速输入时旧结果覆盖新结果 */
	const fileSearchSeqRef = useRef(0);
	/** 工作区根列表旁路：避免 opts.folders 新引用导致所有回调重建 */
	const foldersRef = useRef<readonly YunaFolder[]>(opts.folders ?? []);
	foldersRef.current = opts.folders ?? [];
	/** 目录读取回调旁路（引用不稳定） */
	const listDirRef = useRef(opts.listDir);
	listDirRef.current = opts.listDir;
	/** 项目内搜索回调旁路（引用不稳定） */
	const searchFilesInRootRef = useRef(opts.searchFilesInRoot);
	searchFilesInRootRef.current = opts.searchFilesInRoot;
	/** 根列表版本号（opts 缺省归一化为 0） */
	const foldersVersion = opts.foldersVersion ?? 0;
	const [, fetchKbBases] = useKnowledgeBaseList();
	const [, fetchKbSearch] = useKnowledgeItemSearch();
	/** 拉取函数经 ref 旁路：useRequest 返回的 fetch 引用不稳定，直接入依赖会重复请求 */
	const kbFetchRef = useRef({ fetchKbBases, fetchKbSearch });
	kbFetchRef.current = { fetchKbBases, fetchKbSearch };

	/** @ 选中整库后回调（取局部引用，避免 opts 对象整体进入依赖数组导致回调频繁重建） */
	const onKnowledgeBaseChipAdd = opts.onKnowledgeBaseChipAdd;

	/** 外置浏览器引擎开关（取局部引用，避免 opts 对象整体进入依赖数组） */
	const browserExternal = opts.browserExternal === true;

	/** 菜单打开且为内置引擎时预取已打开标签页：右键能否下钻与页面列表都依赖它 */
	useEffect(() => {
		if (!atOpen || browserExternal) {
			return;
		}
		const seq = ++browserTabsSeqRef.current;
		void (async () => {
			try {
				const resp = await window.yunaShell?.invoke('browser:getActiveTabInfo');
				if (seq !== browserTabsSeqRef.current) {
					return;
				}
				const info = parseBrowserTabInfo(resp);
				setBrowserTabs(info.tabs);
			} catch {
				if (seq === browserTabsSeqRef.current) {
					setBrowserTabs([]);
				}
			} finally {
				if (seq === browserTabsSeqRef.current) {
					setBrowserTabsLoaded(true);
				}
			}
		})();
	}, [atOpen, browserExternal]);

	/** 切换为外置引擎时清空预取与页面子视图（外置不引用内置页面） */
	useEffect(() => {
		if (!browserExternal) {
			return;
		}
		browserTabsSeqRef.current += 1;
		setAtBrowserView(false);
		setBrowserTabs([]);
		setBrowserTabsLoaded(false);
	}, [browserExternal]);

	/** 进入库列表子视图时拉取知识库列表 */
	useEffect(() => {
		if (atKnowledgeView?.kind !== 'bases') {
			return;
		}
		let cancelled = false;
		setKbLoading(true);
		void (async () => {
			try {
				const res = await kbFetchRef.current.fetchKbBases();
				if (!cancelled) {
					setKbItems(knowledgeBasesToMenuItems(res.data?.list ?? []));
				}
			} catch {
				if (!cancelled) {
					setKbItems([]);
				}
			} finally {
				if (!cancelled) {
					setKbLoading(false);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [atKnowledgeView]);

	/** 进入某库文档子视图（或关键词变化）时按后端分页搜索文档 */
	useEffect(() => {
		if (atKnowledgeView?.kind !== 'items') {
			return;
		}
		const baseId = atKnowledgeView.baseId;
		let cancelled = false;
		setKbLoading(true);
		void (async () => {
			try {
				const res = await kbFetchRef.current.fetchKbSearch({
					data: { baseId, keyword: atQuery.trim() || undefined, page: 1, pageSize: 50 },
				});
				if (!cancelled) {
					setKbItems(knowledgeItemsToMenuItems(res.data?.list ?? []));
				}
			} catch {
				if (!cancelled) {
					setKbItems([]);
				}
			} finally {
				if (!cancelled) {
					setKbLoading(false);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [atKnowledgeView, atQuery]);

	const staticItems = useMemo(
		() =>
			buildStaticAtMenuItems({
				currentThreadTitle: opts.currentThreadTitle,
				workspaceOpen: opts.workspaceOpen,
				computerEnabled: opts.computerEnabled === true,
				browserExternal: opts.browserExternal === true,
				// info 未加载时传 undefined：保持默认副标题且不显示下钻箭头
				browserPagesCount: browserTabsLoaded ? browserTabs.length : undefined,
				modelMenuSource: opts.modelMenuSource,
			}),
		[
			opts.currentThreadTitle,
			opts.workspaceOpen,
			opts.computerEnabled,
			opts.browserExternal,
			opts.modelMenuSource,
			browserTabsLoaded,
			browserTabs.length,
		]
	);

	// info 模型与角色菜单项（AH4）：两路数据源合并；数据源缺省时不产生项
	const modelItems = useMemo(
		() =>
			opts.modelMenuSource
				? buildModelAtMenuItems({
						models: opts.modelMenuSource.models,
						roleModels: opts.modelMenuSource.roleModels,
					})
				: [],
		[opts.modelMenuSource]
	);

	// ── 文件搜索（按需 IPC，不依赖预加载的全量文件列表）──────────────────────
	const [fileItems, setFileItems] = useState<AtMenuItem[]>([]);
	const [atFileSearchLoading, setAtFileSearchLoading] = useState(false);
	const searchSeqRef = useRef(0);

	/**
	 * `gitChangedPaths` 作为 useEffect 依赖会让 git 刷新时（每次 setState 新数组）重复触发
	 * IPC 搜索；用 ref 旁路后仅在 atOpen/atQuery 变化时真正跑 IPC。
	 */
	const searchArgsRef = useRef({
		searchFiles: opts.searchFiles,
		gitChangedPaths: opts.gitChangedPaths,
	});
	searchArgsRef.current.searchFiles = opts.searchFiles;
	searchArgsRef.current.gitChangedPaths = opts.gitChangedPaths;

	/** 空 query 时是否已有足够的置顶项可直接展示，无需走 IPC */
	const hasPinnedForEmptyQuery =
		(opts.layoutMode === 'agent' && opts.gitChangedPaths.length > 0) ||
		(opts.layoutMode === 'editor' && !!opts.editorPreviewFile);

	/** 主进程索引完成信号（undefined 归一化为 0，供 effect 依赖数组静态比较） */
	const fileIndexReadyTick = opts.fileIndexReadyTick ?? 0;

	useEffect(() => {
		if (!atOpen) {
			setFileItems([]);
			setAtFileSearchLoading(false);
			return;
		}
		/**
		 * 空 query 场景：按 ≤3 个置顶文件直接展示，跳过 IPC 调用。
		 * 避免每次按下 @ 都把整包 gitChangedPaths 通过 IPC 序列化到主进程再拿回来，
		 * 也避免首帧把大菜单渲染出来后又被覆写，主线程因此明显卡顿。
		 */
		if (!atQuery && hasPinnedForEmptyQuery) {
			searchSeqRef.current += 1;
			setFileItems([]);
			setAtFileSearchLoading(false);
			return;
		}
		const seq = ++searchSeqRef.current;
		const delay = atQuery ? AT_MENU_SEARCH_DEBOUNCE_MS : 0;
		setAtFileSearchLoading(true);
		const timer = window.setTimeout(() => {
			void (async () => {
				try {
					const result = await searchArgsRef.current.searchFiles(
						atQuery,
						searchArgsRef.current.gitChangedPaths,
						AT_MENU_FILE_RESULTS_LIMIT
					);
					if (seq !== searchSeqRef.current) {
						return;
					}
					setFileItems(
						result.items.map((it) => ({
							id: `ws:${it.path}`,
							label: it.label,
							subtitle: it.description,
							insertText: `@${it.path}`,
							icon: 'file' as const,
						}))
					);
				} catch {
					/* ignore */
				} finally {
					if (seq === searchSeqRef.current) {
						setAtFileSearchLoading(false);
					}
				}
			})();
		}, delay);
		return () => {
			window.clearTimeout(timer);
		};
	}, [atOpen, atQuery, hasPinnedForEmptyQuery, fileIndexReadyTick]);

	const filteredStatic = useMemo(
		() => filterAtMenuItems(staticItems, atQuery),
		[staticItems, atQuery]
	);

	/** 模型与角色项按 query 过滤（AH4；与静态项同 filter 语义） */
	const filteredModel = useMemo(
		() => filterAtMenuItems(modelItems, atQuery),
		[modelItems, atQuery]
	);

	/** 行内模型提及后缀补全：`@model:<id>:...` 命中已知模型时展示 effort / speed 行 */
	const modelSuffixQuery = useMemo(
		() => resolveModelMentionSuffixQuery(atQuery, opts.modelMenuSource?.models ?? []),
		[atQuery, opts.modelMenuSource]
	);
	const modelSuffixItems = useMemo(
		() => (modelSuffixQuery ? buildModelSuffixMenuItems(modelSuffixQuery) : []),
		[modelSuffixQuery]
	);

	/** 文件命中优先，静态项殿后；空 query 时按布局将置顶文件提前，且最多展示 3 个文件 */
	const filtered = useMemo<AtMenuItem[]>(() => {
		// info 行内模型提及后缀补全：优先于其他分支展示 effort / speed 行
		if (modelSuffixItems.length > 0) {
			return modelSuffixItems;
		}
		// info 文件树：项目列表 / 当前目录 / 项目内搜索结果
		if (atFileView?.kind === 'roots') {
			return filterAtMenuItems(buildFileRootMenuItems(opts.folders ?? []), atQuery);
		}
		if (atFileView?.kind === 'dir') {
			const items = buildFileDirMenuItems({
				rootKey: atFileView.rootKey,
				rootName: atFileView.rootName,
				rel: atFileView.rel,
				entries: fileEntries,
				truncated: fileTruncated,
				total: fileTotal,
			});
			const filteredItems: AtMenuItem[] = filterAtMenuItems(items, atQuery);
			if (fileError) {
				filteredItems.push({
					id: 'wsdir-error',
					label: fileError,
					insertText: '@',
					icon: 'file',
					disabled: true,
				});
			} else if (!fileLoading && fileEntries.length === 0) {
				filteredItems.push({
					id: 'wsdir-empty',
					label: '空目录',
					insertText: '@',
					icon: 'file',
					disabled: true,
				});
			}
			if (atQuery.trim()) {
				filteredItems.push({
					id: 'wssearch-more',
					label: `在整个项目中搜索「${atQuery.trim()}」`,
					subtitle: atFileView.rootName,
					insertText: '@',
					icon: 'file',
				});
			}
			return filteredItems;
		}
		if (atFileView?.kind === 'search') {
			return [
				{
					id: 'wssearch-back',
					label: '← 返回目录',
					subtitle: `${atFileView.rootName}${atFileView.rel ? ` / ${atFileView.rel}` : ''}`,
					insertText: '@',
					icon: 'folder',
				},
				...fileSearchItems,
			];
		}
		// info 知识库子视图：库列表走前端过滤，文档列表由后端按关键词过滤
		if (atKnowledgeView?.kind === 'bases') {
			return filterAtMenuItems(kbItems, atQuery);
		}
		if (atKnowledgeView?.kind === 'items') {
			return [
				{ id: 'kb-back', label: t('composer.atMenu.knowledgeBaseBack'), insertText: '@知识库', icon: 'book' as const },
				...kbItems,
			];
		}
		// info 模型子视图：返回行 + 模型/角色分组行（走前端关键词过滤）
		if (atModelView) {
			return [
				{ id: 'model-back', label: t('composer.atMenu.modelBack'), insertText: '@model', icon: 'model' as const },
				...filteredModel,
			];
		}
		// info 内置浏览器页面子视图：返回行 + 已打开标签页（走前端关键词过滤）
		if (atBrowserView) {
			const tabs = filterAtMenuItems(buildBrowserTabMenuItems(browserTabs), atQuery);
			return [
				{ id: 'browser-back', label: '← 返回', insertText: STATIC_MENTION_DEFS.browser.token, icon: 'browser' as const },
				...tabs,
			];
		}
		if (!atQuery) {
			const normPath = (p: string) => p.replace(/\\/g, '/');
			let pinned: AtMenuItem[] = [];

			if (opts.layoutMode === 'agent') {
				// agent 布局：取最近 git 改动的前 3 个文件置顶
				pinned = opts.gitChangedPaths
					.slice(0, 3)
					.map((p) => makeFileAtMenuItem(normPath(p)));
			} else if (opts.layoutMode === 'editor') {
				// editor 布局：将左侧当前预览文件置顶
				const preview = opts.editorPreviewFile ? normPath(opts.editorPreviewFile) : '';
				if (preview) {
					pinned = [makeFileAtMenuItem(preview)];
				}
			}

			const pinnedIds = new Set(pinned.map((i) => i.id));
			const rest = fileItems.filter((i) => !pinnedIds.has(i.id));
			const files = [...pinned, ...rest].slice(0, 3);
			return [...files, ...filteredStatic];
		}
		// info 非空查询并入模型/角色行：直接输入模型名即可命中（空 query 仍仅入口行，完整清单留在模型子视图）
		return [...fileItems, ...filteredModel, ...filteredStatic];
	}, [
		atFileView,
		atKnowledgeView,
		atModelView,
		atBrowserView,
		browserTabs,
		kbItems,
		atQuery,
		fileItems,
		fileEntries,
		fileTruncated,
		fileTotal,
		fileError,
		fileLoading,
		fileSearchItems,
		opts.folders,
		filteredStatic,
		filteredModel,
		modelSuffixItems,
		opts.layoutMode,
		opts.editorPreviewFile,
		opts.gitChangedPaths,
		t,
	]);

	const filteredRef = useRef(filtered);
	const highlightRef = useRef(atHighlight);
	/** 菜单层级 ref（键盘导航读取，避免 handleAtKeyDown 因层级变化重建） */
	const knowledgeViewRef = useRef<AtMenuViewLevel>('static');
	useEffect(() => {
		filteredRef.current = filtered;
		highlightRef.current = atHighlight;
		knowledgeViewRef.current = atBrowserView
			? 'browser-pages'
			: atModelView
				? 'models'
				: atKnowledgeView
					? atKnowledgeView.kind
					: atFileView
						? atFileView.kind === 'roots'
							? 'file-roots'
							: atFileView.kind === 'dir'
								? 'file-dir'
								: 'file-search'
						: 'static';
	}, [filtered, atHighlight, atKnowledgeView, atModelView, atBrowserView, atFileView]);

	/** 重置文件树视图状态与缓存（关闭菜单 / 退出文件树） */
	const resetFileView = useCallback(() => {
		fileFetchSeqRef.current += 1;
		fileSearchSeqRef.current += 1;
		setAtFileView(null);
		setFileEntries([]);
		setFileLoading(false);
		setFileError(null);
		setFileTruncated(false);
		setFileTotal(0);
		setFileSearchItems([]);
		setFileSearchLoading(false);
		fileCacheRef.current.clear();
	}, []);

	const closeAtMenu = useCallback(() => {
		lastSyncedAtQueryRef.current = null;
		setAtOpen(false);
		setAtCaretRect(null);
		setAtKnowledgeView(null);
		setKbItems([]);
		setAtModelView(false);
		// info 关闭时清空浏览器页面子视图并作废在途预取
		browserTabsSeqRef.current += 1;
		setAtBrowserView(false);
		setBrowserTabs([]);
		setBrowserTabsLoaded(false);
		resetFileView();
	}, [resetFileView]);

	/** 进入指定项目根下的目录视图（rel 为空串表示项目根） */
	const enterFileDir = useCallback((rootKey: string, rel: string, rootName: string) => {
		setAtKnowledgeView(null);
		setAtModelView(false);
		setAtBrowserView(false);
		setAtFileView({ kind: 'dir', rootKey, rootName, rel });
		setAtHighlight(0);
		setFileEntries([]);
		setFileError(null);
		setFileLoading(true);
		setFileSearchItems([]);
		setFileSearchLoading(false);
	}, []);

	/** 进入内置浏览器页面列表（右键/行尾箭头；无页面或外置引擎时不进入） */
	const enterBrowserPages = useCallback(() => {
		if (browserExternal || browserTabs.length === 0) {
			return;
		}
		setAtKnowledgeView(null);
		setAtModelView(false);
		resetFileView();
		setAtBrowserView(true);
		setAtHighlight(0);
	}, [browserExternal, browserTabs.length, resetFileView]);

	/** 进入文件树入口：多项目先项目列表，单项目直接根目录 */
	const enterFiles = useCallback(() => {
		const folders = foldersRef.current;
		if (folders.length === 0) {
			return;
		}
		if (folders.length === 1) {
			const folder = folders[0];
			if (folder.exists === false) {
				setAtFileView({ kind: 'roots' });
				setAtHighlight(0);
				return;
			}
			enterFileDir(folder.rootKey, '', folder.name);
			return;
		}
		setAtKnowledgeView(null);
		setAtModelView(false);
		setAtBrowserView(false);
		setAtFileView({ kind: 'roots' });
		setAtHighlight(0);
		setFileEntries([]);
		setFileError(null);
		setFileLoading(false);
		setFileSearchItems([]);
		setFileSearchLoading(false);
	}, [enterFileDir]);

	/** 进入项目根目录（右键项目根行） */
	const enterFileRoot = useCallback(
		(item: AtMenuItem) => {
			const node = item.fileNode;
			if (!node || node.kind !== 'root' || item.disabled) {
				return;
			}
			enterFileDir(node.rootKey, '', node.rootName ?? node.label ?? item.label);
		},
		[enterFileDir]
	);

	/** 退出文件树回到静态顶层 */
	const exitFiles = useCallback(() => {
		resetFileView();
		setAtHighlight(0);
	}, [resetFileView]);

	/** 文件树左键返回：目录 → 父级；根 → 项目列表/顶层；项目列表 → 顶层；搜索 → 目录 */
	const fileBack = useCallback(() => {
		if (!atFileView) {
			return;
		}
		if (atFileView.kind === 'roots') {
			exitFiles();
			return;
		}
		if (atFileView.kind === 'search') {
			enterFileDir(atFileView.rootKey, atFileView.rel, atFileView.rootName);
			return;
		}
		if (atFileView.rel === '') {
			if (foldersRef.current.length > 1) {
				setAtFileView({ kind: 'roots' });
				setAtHighlight(0);
				setFileEntries([]);
				setFileError(null);
				setFileLoading(false);
			} else {
				exitFiles();
			}
			return;
		}
		enterFileDir(atFileView.rootKey, parentDirRel(atFileView.rel), atFileView.rootName);
	}, [atFileView, enterFileDir, exitFiles]);

	/** 进入当前项目的文件名搜索结果视图 */
	const enterFileSearch = useCallback(() => {
		if (atFileView?.kind !== 'dir') {
			return;
		}
		setAtFileView({
			kind: 'search',
			rootKey: atFileView.rootKey,
			rootName: atFileView.rootName,
			rel: atFileView.rel,
		});
		setAtHighlight(0);
		setFileSearchItems([]);
		setFileSearchLoading(true);
	}, [atFileView]);

	const getRich = useCallback(() => {
		switch (atSlotRef.current) {
			case 'hero':
				return richRefs.hero.current;
			case 'bottom':
				return richRefs.bottom.current;
			case 'inline':
				return richRefs.inline.current;
			default:
				return null;
		}
	}, [richRefs.hero, richRefs.bottom, richRefs.inline]);

	const makeDomHandlers = useCallback(
		(root: HTMLElement): FileChipDomHandlers => ({
			onPreview: opts.onFileChipPreview,
			onStructureChange: () => {
				getSegmentsSetter(atSlotRef.current)(readSegmentsFromRoot(root));
			},
			onKnowledgeChipRemove: opts.onKnowledgeChipRemove,
		}),
		[opts.onFileChipPreview, getSegmentsSetter, opts.onKnowledgeChipRemove]
	);

	const syncAtFromRich = useCallback(
		(root: HTMLElement, slot: AtComposerSlot) => {
			atSlotRef.current = slot;
			const slice = textBeforeCaretForAt(root);
			const caret = slice.length;
			const r = getAtMentionRange(slice, caret);
			if (!r) {
				closeAtMenu();
				return;
			}
			const q = r.query;
			const prevQ = lastSyncedAtQueryRef.current;
			lastSyncedAtQueryRef.current = q;
			setAtQuery(q);
			setAtCaretRect(snapshotDomRect(getCaretRectFromRichRoot(root)));
			setAtOpen(true);
			if (prevQ !== q) {
				setAtHighlight(0);
			} else {
				setAtHighlight((h) => {
					const len = filteredRef.current.length;
					if (len <= 0) {
						return 0;
					}
					return Math.min(Math.max(0, h), len - 1);
				});
			}
		},
		[closeAtMenu]
	);

	/** 文件树目录加载：缓存优先，请求序号防旧结果覆盖 */
	useEffect(() => {
		if (atFileView?.kind !== 'dir') {
			return;
		}
		const { rootKey, rel } = atFileView;
		const key = `${rootKey}\u0000${rel}`;
		const cached = fileCacheRef.current.get(key);
		if (cached) {
			setFileEntries(cached.entries);
			setFileTruncated(cached.truncated);
			setFileTotal(cached.total);
			setFileError(null);
			setFileLoading(false);
			return;
		}
		const listDir = listDirRef.current;
		if (!listDir) {
			setFileEntries([]);
			setFileError('当前环境不支持目录浏览');
			setFileLoading(false);
			return;
		}
		const seq = ++fileFetchSeqRef.current;
		setFileLoading(true);
		setFileError(null);
		void listDir(rootKey, rel)
			.then((data) => {
				if (seq !== fileFetchSeqRef.current) {
					return;
				}
				if (!data) {
					setFileEntries([]);
					setFileError('无法读取目录');
					return;
				}
				fileCacheRef.current.set(key, data);
				setFileEntries(data.entries);
				setFileTruncated(data.truncated);
				setFileTotal(data.total);
			})
			.catch(() => {
				if (seq === fileFetchSeqRef.current) {
					setFileEntries([]);
					setFileError('无法读取目录');
				}
			})
			.finally(() => {
				if (seq === fileFetchSeqRef.current) {
					setFileLoading(false);
				}
			});
	}, [atFileView]);

	/** 文件树项目内搜索：查询词变化防抖重跑，序号防旧结果覆盖 */
	useEffect(() => {
		if (atFileView?.kind !== 'search') {
			return;
		}
		const query = atQuery.trim();
		if (!query) {
			setFileSearchItems([]);
			setFileSearchLoading(false);
			return;
		}
		const search = searchFilesInRootRef.current;
		if (!search) {
			setFileSearchItems([]);
			setFileSearchLoading(false);
			return;
		}
		const seq = ++fileSearchSeqRef.current;
		setFileSearchItems([]);
		setFileSearchLoading(true);
		const timer = window.setTimeout(() => {
			void (async () => {
				try {
					const items = await search(query, atFileView.rootKey, 30);
					if (seq !== fileSearchSeqRef.current) {
						return;
					}
					setFileSearchItems(
						items.map((it) => ({
							id: `ws:${atFileView.rootKey === MAIN_ROOT_KEY ? it.path : `${atFileView.rootKey}::${it.path}`}`,
							label: it.label,
							subtitle: it.description || it.path,
							insertText: `@${it.path}`,
							icon: 'file' as const,
							fileNode: { kind: 'file' as const, rootKey: atFileView.rootKey, rel: it.path },
						}))
					);
				} catch {
					if (seq === fileSearchSeqRef.current) {
						setFileSearchItems([]);
					}
				} finally {
					if (seq === fileSearchSeqRef.current) {
						setFileSearchLoading(false);
					}
				}
			})();
		}, AT_MENU_SEARCH_DEBOUNCE_MS);
		return () => {
			window.clearTimeout(timer);
		};
	}, [atFileView, atQuery]);

	/** 根列表变化：当前文件树根被移除/失联时回退 */
	useEffect(() => {
		if (!atFileView || atFileView.kind === 'roots') {
			return;
		}
		const folder = foldersRef.current.find((item) => item.rootKey === atFileView.rootKey);
		if (folder && folder.exists !== false) {
			return;
		}
		if (foldersRef.current.length > 1) {
			setAtFileView({ kind: 'roots' });
			setFileEntries([]);
			setFileError(null);
			setFileLoading(false);
		} else {
			resetFileView();
		}
		setAtHighlight(0);
	}, [foldersVersion, atFileView, resetFileView]);

	/** 窗口缩放、侧栏拖拽、滚动后 @ 菜单位置依赖的光标矩形会过期，需重新测量 */
	useEffect(() => {
		if (!atOpen) {
			return;
		}
		let rafFollowUp = 0;
		const reposition = () => {
			const root = getRich();
			if (!root) {
				return;
			}
			const slice = textBeforeCaretForAt(root);
			const caret = slice.length;
			const mention = getAtMentionRange(slice, caret);
			if (!mention) {
				closeAtMenu();
				return;
			}
			const rect = getCaretRectFromRichRoot(root);
			const snap = snapshotDomRect(rect);
			if (snap) {
				setAtCaretRect(snap);
			}
		};
		/**
		 * 先同步量一次：ResizeObserver 在布局之后触发，此时 getBoundingClientRect 与 fixed 菜单同一坐标系。
		 * 再跟一帧 rAF：覆盖 window.resize 略早于子节点 flex 排版的偶发情况。
		 * 避免双 rAF，否则窗口拉高后会有约两帧仍用旧坐标，菜单与输入框明显分离。
		 */
		const scheduleReposition = () => {
			cancelAnimationFrame(rafFollowUp);
			reposition();
			rafFollowUp = requestAnimationFrame(() => {
				rafFollowUp = 0;
				reposition();
			});
		};
		scheduleReposition();
		window.addEventListener('resize', scheduleReposition);
		window.addEventListener('scroll', scheduleReposition, true);
		const richRoot = getRich();
		const roRich =
			typeof ResizeObserver !== 'undefined' && richRoot ? new ResizeObserver(scheduleReposition) : null;
		if (richRoot && roRich) {
			roRich.observe(richRoot);
		}
		const docEl = typeof document !== 'undefined' ? document.documentElement : null;
		const roDoc =
			typeof ResizeObserver !== 'undefined' && docEl ? new ResizeObserver(scheduleReposition) : null;
		if (docEl && roDoc) {
			roDoc.observe(docEl);
		}
		const vv = typeof window !== 'undefined' ? window.visualViewport : null;
		if (vv) {
			vv.addEventListener('resize', scheduleReposition);
			vv.addEventListener('scroll', scheduleReposition);
		}
		const unsubLayout = window.yunaShell?.subscribeLayout?.(scheduleReposition);
		return () => {
			cancelAnimationFrame(rafFollowUp);
			window.removeEventListener('resize', scheduleReposition);
			window.removeEventListener('scroll', scheduleReposition, true);
			roRich?.disconnect();
			roDoc?.disconnect();
			if (vv) {
				vv.removeEventListener('resize', scheduleReposition);
				vv.removeEventListener('scroll', scheduleReposition);
			}
			unsubLayout?.();
		};
	}, [atOpen, getRich, closeAtMenu]);

	const applyAtSelection = useCallback(
		(item: AtMenuItem) => {
			const root = getRich();
			if (!root) {
				closeAtMenu();
				return;
			}
			const slice = textBeforeCaretForAt(root);
			const caret = slice.length;
			const r = getAtMentionRange(slice, caret);
			if (!r) {
				closeAtMenu();
				return;
			}
			const h = makeDomHandlers(root);
			if (item.disabled) {
				return;
			}
			// info 行内模型提及后缀行：插入带 effort / speed 的模型 chip，wire 归一化在主进程
			if (item.id.startsWith('modelsuffix:')) {
				const base = modelSuffixQuery?.base ?? item.insertText.replace(/^@model:/, '');
				const chipName = modelSuffixQuery?.model.displayName?.trim() || base;
				applyModelMentionChipFromAtMention(
					root,
					base,
					chipName,
					newSegmentId(),
					h,
					item.modelModifiers ?? {}
				);
				closeAtMenu();
				return;
			}
			/** 插入 @Browser 标签并附带页面标题/URL 上下文 */
			const insertBrowserTag = (title: string, url: string) => {
				const context = url
					? `${title ? `「${title}」` : ''}${url} `
					: '（内置浏览器未打开页面，请先在浏览器布局中打开一个网页） ';
				applyStaticTagInsert(root, STATIC_MENTION_DEFS.browser.label, STATIC_MENTION_DEFS.browser.token, h, context);
			};
			// info 文件树入口：进入项目列表或单项目根目录
			if (item.id === 'files') {
				enterFiles();
				return;
			}
			if (item.id === 'wssearch-more') {
				enterFileSearch();
				return;
			}
			if (item.id === 'wssearch-back' || item.id === 'wsdirup') {
				fileBack();
				return;
			}
			// info 引用当前文件夹（根目录用 '.' 表示整个项目）
			if (item.id === 'wsdirref' && atFileView?.kind === 'dir') {
				const rootKey = atFileView.rootKey === MAIN_ROOT_KEY ? undefined : atFileView.rootKey;
				const rel = atFileView.rel === '' ? '.' : atFileView.rel;
				const label = atFileView.rel
					? atFileView.rel.split('/').pop() ?? atFileView.rootName
					: atFileView.rootName;
				applyFolderChipFromAtMention(root, rel, newSegmentId(), h, rootKey, label);
				closeAtMenu();
				return;
			}
			// info 文件树行：文件/文件夹直接引用
			if (item.fileNode) {
				const node = item.fileNode;
				const rootKey = node.rootKey === MAIN_ROOT_KEY ? undefined : node.rootKey;
				if (node.kind === 'file') {
					applyFileChipFromAtMention(root, node.rel, newSegmentId(), h, undefined, rootKey);
				} else {
					const rel = node.kind === 'root' ? '.' : node.rel;
					const label =
						node.label ??
						(node.rel ? node.rel.split('/').pop() ?? node.rel : item.label);
					applyFolderChipFromAtMention(root, rel, newSegmentId(), h, rootKey, label);
				}
				closeAtMenu();
				return;
			}
			// info 知识库子视图导航与引用
			if (item.id === 'knowledge') {
				setAtBrowserView(false);
				setAtKnowledgeView({ kind: 'bases' });
				setAtHighlight(0);
				return;
			}
			if (item.id === 'kb-back') {
				setAtKnowledgeView({ kind: 'bases' });
				setAtHighlight(0);
				return;
			}
			// info 模型子视图导航：入口行进入 / 返回行回到顶层
			if (item.id === 'models') {
				setAtBrowserView(false);
				setAtModelView(true);
				setAtHighlight(0);
				return;
			}
			if (item.id === 'model-back') {
				setAtModelView(false);
				setAtHighlight(0);
				return;
			}
			// info 内置浏览器页面子视图导航与引用
			if (item.id === 'browser-back') {
				setAtBrowserView(false);
				setAtHighlight(0);
				return;
			}
			if (item.id.startsWith('browsertab:')) {
				const tab = browserTabs.find((candidate) => `browsertab:${candidate.id}` === item.id);
				if (tab) {
					insertBrowserTag(tab.title, tab.url);
				}
				closeAtMenu();
				return;
			}
			if (item.id.startsWith('kb:')) {
				const baseId = Number(item.id.slice(3));
				if (Number.isInteger(baseId)) {
					applyKnowledgeBaseChipFromAtMention(root, baseId, item.label, newSegmentId(), h);
					onKnowledgeBaseChipAdd?.(baseId);
				}
				closeAtMenu();
				return;
			}
			if (item.id.startsWith('kbi:')) {
				const itemId = item.id.slice(4);
				const baseId = atKnowledgeView?.kind === 'items' ? atKnowledgeView.baseId : 0;
				if (itemId) {
					applyKnowledgeItemChipFromAtMention(root, itemId, baseId, item.label, newSegmentId(), h);
				}
				closeAtMenu();
				return;
			}
			if (item.id.startsWith('ws:')) {
				const rest = item.id.slice(3);
				// info 参考项目搜索结果 path 为 `rootKey::rel`：拆出 rootKey 随 chip 落段，主项目无分隔符保持原样
				const sep = rest.indexOf('::');
				const rootKey = sep > 0 ? rest.slice(0, sep) : undefined;
				const rel = sep > 0 ? rest.slice(sep + 2) : rest;
				applyFileChipFromAtMention(root, rel, newSegmentId(), h, undefined, rootKey);
				closeAtMenu();
				return;
			}
			// info 模型与角色提及（AH4）：插入模型提及 chip（发送 wire 仍为 @model:<selector>，主进程归一化为授权标签）
			if (item.id.startsWith('model:') || item.id.startsWith('role:')) {
				const selector = item.insertText.replace(/^@model:/, '');
				applyModelMentionChipFromAtMention(root, selector, item.label, newSegmentId(), h);
				closeAtMenu();
				return;
			}
			// info 静态提及视觉 tag（Branch/Files/电脑操作）：展示 tag 化，wire 仍为原文本 token
			if (item.id === 'branch' || item.id === 'computer') {
				applyStaticTagInsert(root, item.label, item.insertText, h);
				closeAtMenu();
				return;
			}
			if (item.id === 'browser') {
				// info 外置引擎：仅插入 Browser tag，不查询内置浏览器
				if (browserExternal) {
					applyStaticTagInsert(root, item.label, item.insertText, h);
					closeAtMenu();
					return;
				}
				// info 内置引擎：回车直接引用当前活动页（页面列表由右键/行尾箭头进入）
				closeAtMenu();
				void (async () => {
					let title = '';
					let url = '';
					try {
						// info 回车始终取新鲜回执，避免菜单打开期间页面已切换
						const resp = await window.yunaShell?.invoke('browser:getActiveTabInfo');
						const info = parseBrowserTabInfo(resp);
						title = info.activeTitle;
						url = info.activeUrl;
					} catch {
						url = '';
					}
					// info 回执不可用（窗口刚关/通道异常）时用菜单打开时的预取兜底
					if (!url) {
						const cachedActive = browserTabs.find((tab) => tab.isActive);
						title = cachedActive?.title ?? '';
						url = cachedActive?.url ?? '';
					}
					insertBrowserTag(title, url);
				})();
				return;
			}
			if (item.id === 'past-chats') {
				// info @PastChats：拉取最近会话标题，注入为可引用上下文清单
				closeAtMenu();
				void (async () => {
					let insert: string;
					try {
						const resp = (await window.yunaShell?.invoke('threads:listLight')) as
							| { ok?: boolean; threads?: Array<{ id?: string; title?: string; updatedAt?: number }> }
							| undefined;
						const threads = (resp?.threads ?? [])
							.filter((x): x is { id: string; title?: string; updatedAt?: number } => typeof x?.id === 'string')
							.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
							.slice(0, 5);
						if (threads.length) {
							const lines = threads
								.map((x, i) => `${i + 1}. ${(x.title ?? '').trim() || '（无标题会话）'}`)
								.join('\n');
							insert = `@PastChats 最近会话：\n${lines}\n `;
						} else {
							insert = '@PastChats（暂无历史会话） ';
						}
					} catch {
						insert = '@PastChats（无法获取会话列表） ';
					}
					applyStaticMentionInsert(root, insert, h);
				})();
				return;
			}
			const insert = item.insertText.endsWith(' ') ? item.insertText : `${item.insertText} `;
			applyStaticMentionInsert(root, insert, h);
			closeAtMenu();
		},
		[
			closeAtMenu,
			getRich,
			makeDomHandlers,
			atKnowledgeView,
			atFileView,
			enterFiles,
			enterFileSearch,
			fileBack,
			onKnowledgeBaseChipAdd,
			browserExternal,
			browserTabs,
			modelSuffixQuery,
		]
	);

	/** 避免 applyAtSelection 随 onFileChipPreview 等抖动 → handleAtKeyDown 重建 → sharedComposerProps 连带失效 */
	const applyAtSelectionRef = useRef(applyAtSelection);
	applyAtSelectionRef.current = applyAtSelection;

	/** 展开子视图（行尾箭头点击 / 右方向键）：知识库库行 → 文档列表；模型入口行 → 模型列表 */
	const openAtSubmenu = useCallback(
		(item: AtMenuItem) => {
			if (item.disabled) {
				return;
			}
			if (item.id === 'files') {
				enterFiles();
				return;
			}
			if (item.id === 'browser') {
				enterBrowserPages();
				return;
			}
			if (item.fileNode?.kind === 'root') {
				enterFileRoot(item);
				return;
			}
			if (item.fileNode?.kind === 'dir' && item.submenu) {
				enterFileDir(
					item.fileNode.rootKey,
					item.fileNode.rel,
					item.fileNode.rootName ?? item.label
				);
				return;
			}
			if (item.id === 'models') {
				setAtBrowserView(false);
				setAtModelView(true);
				setAtHighlight(0);
				return;
			}
			if (item.id.startsWith('kb:')) {
				const baseId = Number(item.id.slice(3));
				if (Number.isInteger(baseId)) {
					setAtBrowserView(false);
					setAtKnowledgeView({ kind: 'items', baseId, baseName: item.label });
					setAtHighlight(0);
				}
			}
		},
		[enterFileDir, enterFileRoot, enterFiles, enterBrowserPages]
	);

	/** + 菜单切换库选中时同步内联 chip（选中=末尾插入，取消=移除） */
	const syncKnowledgeBaseChip = useCallback(
		(baseId: number, name: string, selected: boolean) => {
			const root = richRefs.bottom.current ?? richRefs.hero.current ?? richRefs.inline.current;
			if (!root) {
				return;
			}
			if (selected) {
				insertKnowledgeBaseChipAtEnd(root, baseId, name, newSegmentId(), makeDomHandlers(root));
			} else if (removeKnowledgeBaseChip(root, baseId)) {
				getSegmentsSetter(atSlotRef.current)(readSegmentsFromRoot(root));
			}
		},
		[richRefs.bottom, richRefs.hero, richRefs.inline, makeDomHandlers, getSegmentsSetter]
	);

	const handleAtKeyDown = useCallback(
		(e: React.KeyboardEvent): boolean => {
			if (!atOpen) {
				return false;
			}
			// info 左右方向键：右键下钻（知识库根项 / 模型根项 / 库行），左键返回上一级；
			// info 无层级可动时不吞键，放行给输入框光标移动；回车选择语义不变
			if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
				const list = filteredRef.current;
				const it = list.length ? list[Math.min(highlightRef.current, list.length - 1)] : undefined;
				const nav = resolveAtMenuArrowNav({
					key: e.key,
					view: knowledgeViewRef.current,
					item: it,
				});
				if (nav.kind !== 'none') {
					e.preventDefault();
					if (nav.kind === 'enter-files') {
						enterFiles();
					} else if (nav.kind === 'enter-file-root') {
						enterFileRoot(nav.item);
					} else if (nav.kind === 'enter-file-dir') {
						const node = nav.item.fileNode;
						if (node) {
							enterFileDir(node.rootKey, node.rel, node.rootName ?? nav.item.label);
						}
					} else if (nav.kind === 'file-back') {
						fileBack();
					} else if (nav.kind === 'exit-files') {
						exitFiles();
					} else if (nav.kind === 'enter-knowledge') {
						setAtBrowserView(false);
						setAtKnowledgeView({ kind: 'bases' });
						setAtHighlight(0);
					} else if (nav.kind === 'enter-models') {
						setAtBrowserView(false);
						setAtModelView(true);
						setAtHighlight(0);
					} else if (nav.kind === 'enter-browser') {
						enterBrowserPages();
					} else if (nav.kind === 'enter-submenu') {
						openAtSubmenu(nav.item);
					} else if (nav.kind === 'back') {
						setAtKnowledgeView(nav.to === 'bases' ? { kind: 'bases' } : null);
						setAtModelView(false);
						// info 返回顶层时同步退出内置浏览器页面视图
						if (nav.to === 'static') {
							setAtBrowserView(false);
						}
						setAtHighlight(0);
					}
					return true;
				}
			}
			if (filteredRef.current.length === 0) {
				if (e.key === 'Escape') {
					e.preventDefault();
					e.stopPropagation();
					closeAtMenu();
					return true;
				}
				if (e.key === 'Enter' && !e.shiftKey) {
					e.preventDefault();
					return true;
				}
				return false;
			}
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				setAtHighlight((h) => (h + 1) % filteredRef.current.length);
				return true;
			}
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				setAtHighlight((h) => (h - 1 + filteredRef.current.length) % filteredRef.current.length);
				return true;
			}
			if (e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				const list = filteredRef.current;
				const hi = highlightRef.current;
				const it = list[Math.min(hi, list.length - 1)];
				if (it && !it.disabled) {
					applyAtSelectionRef.current(it);
				}
				return true;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				closeAtMenu();
				return true;
			}
			return false;
		},
		[
			atOpen,
			closeAtMenu,
			openAtSubmenu,
			enterFiles,
			enterFileRoot,
			enterFileDir,
			enterBrowserPages,
			fileBack,
			exitFiles,
		]
	);

	return {
		atMenuOpen: atOpen,
		atMenuItems: filtered,
		atMenuHighlight: atHighlight,
		atMenuFileSearchLoading:
			atFileSearchLoading || kbLoading || fileLoading || fileSearchLoading,
		atMenuBreadcrumb: atBrowserView
			? '内置浏览器页面'
			: atModelView
				? t('composer.atMenu.modelTitle')
				: atKnowledgeView
					? atKnowledgeView.kind === 'bases'
						? t('composer.atMenu.knowledgeBaseTitle')
						: t('composer.atMenu.knowledgeBaseDoc', { name: atKnowledgeView.baseName })
					: atFileView
						? atFileView.kind === 'roots'
							? '选择项目文件夹'
							: atFileView.kind === 'search'
								? `搜索结果 · ${atFileView.rootName}`
								: atFileView.rel
									? `${atFileView.rootName} / ${atFileView.rel}`
									: atFileView.rootName
						: null,
		atCaretRect,
		syncAtFromRich,
		setAtMenuHighlight: setAtHighlight,
		applyAtSelection,
		handleAtKeyDown,
		closeAtMenu,
		openAtSubmenu,
		syncKnowledgeBaseChip,
	};
}
