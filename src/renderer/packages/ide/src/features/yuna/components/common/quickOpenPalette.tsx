import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileTypeIcon } from '../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { useExplorerQuickCommands } from './explorerQuickCommands';
import { shouldIgnoreComposerKeyForIme } from '../../../../../../agent-chat/src/utils/composerImeGuard';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';

type QuickMode = 'files' | 'commands' | 'symbol' | 'text' | 'goline';

export type ParsedQuickOpen = {
	mode: QuickMode;
	filter: string;
	line?: number;
};

/** 高亮区间（与主进程 fuzzyFileSearchCore.HighlightRange 同形） */
export type HighlightRange = { start: number; end: number };

export function parseQuickOpenInput(raw: string): ParsedQuickOpen {
	const s = raw;
	if (s.startsWith('>')) {
		return { mode: 'commands', filter: s.slice(1).trim() };
	}
	if (s.startsWith('@')) {
		return { mode: 'symbol', filter: s.slice(1).trim() };
	}
	if (s.startsWith('%')) {
		return { mode: 'text', filter: s.slice(1).trim() };
	}
	const lineOnly = s.match(/^:(\d+)$/);
	if (lineOnly) {
		const line = parseInt(lineOnly[1], 10);
		return { mode: 'goline', filter: '', line: Number.isFinite(line) ? line : undefined };
	}
	const fileLine = s.match(/^(.+):(\d+)$/);
	if (fileLine) {
		const pathPart = fileLine[1].trim();
		const ln = parseInt(fileLine[2], 10);
		if (pathPart && Number.isFinite(ln) && ln > 0) {
			return { mode: 'files', filter: pathPart, line: ln };
		}
	}
	return { mode: 'files', filter: s.trim() };
}

function isMacPlatform(): boolean {
	if (typeof navigator === 'undefined') {
		return false;
	}
	return /Mac|iPhone|iPod|iPad/i.test(navigator.platform) || navigator.userAgent.includes('Mac');
}

function kbdPrimary(): string {
	return isMacPlatform() ? '⌘' : 'Ctrl+';
}

function fileBasename(rel: string): string {
	const n = rel.replace(/\\/g, '/');
	return n.split('/').pop() || n;
}

function parentDir(rel: string): string {
	const n = rel.replace(/\\/g, '/');
	const i = n.lastIndexOf('/');
	return i <= 0 ? '' : n.slice(0, i);
}

/** 高亮文本：按区间切分，命中段包 <mark>（空/无命中区间时原样输出） */
function HighlightedText({ text, ranges }: { text: string; ranges?: HighlightRange[] }) {
	const r = ranges?.filter((h) => h.start >= 0 && h.end > h.start && h.start < text.length) ?? [];
	if (r.length === 0) {
		return <>{text}</>;
	}
	const parts: React.ReactNode[] = [];
	let cursor = 0;
	for (const h of r) {
		const start = Math.min(Math.max(h.start, 0), text.length);
		const end = Math.min(Math.max(h.end, start), text.length);
		if (start > cursor) {
			parts.push(text.slice(cursor, start));
		}
		if (end > start) {
			parts.push(
				<mark key={`${start}-${end}`} className="ref-quick-open-highlight">
					{text.slice(start, end)}
				</mark>,
			);
		}
		cursor = end;
	}
	if (cursor < text.length) {
		parts.push(text.slice(cursor));
	}
	return <>{parts}</>;
}

/** 拆分参考项目路径前缀：`rootKey::rel` → { rootKey, rel }；主项目路径返回 null（与 searchFiles 前缀约定一致） */
function splitReferencePrefix(path: string): { rootKey: string; rel: string } | null {
	const i = path.indexOf('::');
	if (i <= 0) {
		return null;
	}
	return { rootKey: path.slice(0, i), rel: path.slice(i + 2) };
}

function lineAppliesToPath(relPath: string, pathFilter: string, line: number | undefined): line is number {
	if (line == null || line <= 0 || !pathFilter.trim()) {
		return false;
	}
	const want = pathFilter.replace(/\\/g, '/');
	const n = relPath.replace(/\\/g, '/');
	if (n === want || n.endsWith(`/${want}`)) {
		return true;
	}
	/* 仅文件名（无路径）时：允许与所选文件基名一致时带行号打开 */
	if (!want.includes('/') && fileBasename(want) === fileBasename(n)) {
		return true;
	}
	return false;
}

/** 菜单栏按钮上展示的快捷键文案 */
export function quickOpenPrimaryShortcutLabel(): string {
	return `${kbdPrimary()}P`;
}

/** 保存（文件菜单等） */
export function saveShortcutLabel(): string {
	return `${kbdPrimary()}S`;
}

type ActionDef = {
	id: string;
	labelKey: string;
	kbd?: string;
	insertPrefix?: string;
};

/** 扩展命令面板条目（与主进程 `extensions:commands` 返回同形，另带展示用扩展 id） */
export type QuickOpenExtensionCommand = { id: string; title: string; extensionId: string };

type NavRow =
	| { kind: 'action'; id: string; label: string; kbd?: string; insertPrefix?: string }
	| { kind: 'command'; id: string; label: string; source: string }
	| { kind: 'explorerCommand'; id: string; label: string; enabled: boolean; run: () => void }
	| {
			kind: 'file';
			path: string;
			recent: boolean;
			gitChanged?: boolean;
			labelHighlights?: HighlightRange[];
			descriptionHighlights?: HighlightRange[];
	  }
	| { kind: 'folder'; path: string }
	| { kind: 'symbol'; name: string; path: string; line: number; symKind: string; nameHighlights?: HighlightRange[] };

const MAX_FILES = 80;

/** 命令模式最多展示的命令行数（有界渲染，避免 10k 命令一次性铺满 DOM） */
export const MAX_COMMAND_ROWS = 200;

export type QuickOpenPaletteProps = {
	open: boolean;
	onClose: () => void;
	workspaceOpen: boolean;
	workspaceFiles: string[];
	recentFilePaths: string[];
	homeRecentFolders: string[];
	activeFilePath: string;
	onOpenFile: (relPath: string, line?: number, endLine?: number) => void;
	onOpenWorkspaceFolder: (fullPath: string) => void;
	onOpenWorkspacePicker: () => void;
	onOpenSettings: () => void;
	/** 打开归档会话检索（缺省则该动作不显示行为） */
	onOpenArchiveSearch?: () => void;
	onFocusSearchSidebar: (initialQuery: string) => void;
	onGoToLine: (line: number) => void;
	/** 打开时预填输入框（例如命令模式 `>`） */
	initialQuery?: string;
	/** `@` 符号模式：按名称搜索工作区导出符号（主进程索引） */
	searchWorkspaceSymbols?: (query: string) => Promise<{ name: string; path: string; line: number; kind: string; highlights?: HighlightRange[] }[]>;
	/** 文件搜索：主进程评分 top-K；缺省时回落本地全量模糊评分 */
	searchFiles?: (query: string, gitChangedPaths: string[], limit: number, recentPaths: string[]) => Promise<FileSearchResult>;
	/** 主进程侧透传的 git 变更相对路径（提权用） */
	gitChangedPaths?: string[];
	/** 参考项目名映射（rootKey → 展示名）：参考条目 description 显示项目名前缀 */
	referenceNames?: Record<string, string>;
	/** 扩展命令列举（命令模式下合并进结果；缺省则不展示扩展命令） */
	listExtensionCommands?: () => Promise<QuickOpenExtensionCommand[]>;
	/** 执行扩展命令（由调用方负责激活触发与错误提示） */
	onRunExtensionCommand?: (id: string) => void;
	t: TFunction;
};

/** 文件搜索结果条目（与 useWorkspaceManager.WorkspaceFileSearchItem 同形） */
export type FileSearchResultItem = {
	path: string;
	label: string;
	description: string;
	recent?: boolean;
	gitChanged?: boolean;
	labelHighlights?: HighlightRange[];
	descriptionHighlights?: HighlightRange[];
};

/** 文件搜索结果（与 useWorkspaceManager.WorkspaceFileSearchResult 同形；approximate 缺省视为精确） */
export type FileSearchResult = {
	items: FileSearchResultItem[];
	approximate?: boolean;
};

export function QuickOpenPalette({
	open,
	onClose,
	workspaceOpen,
	workspaceFiles,
	recentFilePaths,
	homeRecentFolders,
	activeFilePath,
	onOpenFile,
	onOpenWorkspaceFolder,
	onOpenWorkspacePicker,
	onOpenSettings,
	onOpenArchiveSearch,
	onFocusSearchSidebar,
	onGoToLine,
	initialQuery = '',
	searchWorkspaceSymbols,
	searchFiles,
	gitChangedPaths,
	referenceNames,
	listExtensionCommands,
	onRunExtensionCommand,
	t,
}: QuickOpenPaletteProps) {
	const [query, setQuery] = useState('');
	const [selected, setSelected] = useState(0);
	const [extensionCommands, setExtensionCommands] = useState<QuickOpenExtensionCommand[]>([]);
	const [symbolHits, setSymbolHits] = useState<{ name: string; path: string; line: number; kind: string; highlights?: HighlightRange[] }[]>([]);
	const [remoteFileHits, setRemoteFileHits] = useState<FileSearchResultItem[]>([]);
	// 最近一次远端文件搜索是否为近似结果（主/参考项目多组已聚合为单一标记）
	const [remoteFileApproximate, setRemoteFileApproximate] = useState(false);
	const [fileSearchLoading, setFileSearchLoading] = useState(false);
	const fileSearchSeqRef = useRef(0);
	// 文件搜索取消控制器（单飞：新查询/关闭时 abort，旧请求结果不得回填）
	const fileSearchAbortRef = useRef<AbortController | null>(null);
	// 符号搜索序号与取消控制器（单飞：旧请求结果不得回填）
	const symbolSearchSeqRef = useRef(0);
	const symbolSearchAbortRef = useRef<AbortController | null>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

	const parsed = useMemo(() => parseQuickOpenInput(query), [query]);
	// info 资源管理器命令清单由挂载层注册（无工作区时为空，命令模式自动隐藏）
	const explorerQuickCommands = useExplorerQuickCommands();

	// info 提权路径列表用 ref 承载最新值：调用方（含缺省值）可能每次渲染产生新数组引用，
	// info 若直接作为 useEffect 依赖会导致搜索 effect 无限重跑（结果永不回填、loading 卡死）
	const gitChangedPathsRef = useRef(gitChangedPaths ?? []);
	gitChangedPathsRef.current = gitChangedPaths ?? [];
	const recentFilePathsRef = useRef(recentFilePaths);
	recentFilePathsRef.current = recentFilePaths;

	/**
	 * 本地文件兜底小写索引：recent 优先 + 工作区文件去重，
	 * 预计算 path/base 小写串，避免每次按键对全量文件重复 toLowerCase。
	 */
	const localFileIndex = useMemo(() => {
		const recentSet = new Set(recentFilePaths);
		const gitSet = new Set((gitChangedPaths ?? []).map((p) => p.replace(/\\/g, '/')));
		const seen = new Set<string>();
		const out: { item: FileSearchResultItem; pathLower: string; baseLower: string }[] = [];
		const push = (raw: string, recent: boolean): void => {
			const norm = raw.replace(/\\/g, '/');
			if (seen.has(norm)) {
				return;
			}
			seen.add(norm);
			const base = fileBasename(norm);
			out.push({
				item: { path: norm, label: base, description: parentDir(norm), recent, gitChanged: gitSet.has(norm) },
				pathLower: norm.toLowerCase(),
				baseLower: base.toLowerCase(),
			});
		};
		for (const p of recentFilePaths) {
			push(p, true);
		}
		for (const p of workspaceFiles) {
			push(p, recentSet.has(p.replace(/\\/g, '/')));
		}
		return out;
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [workspaceFiles, recentFilePaths.join('\n'), (gitChangedPaths ?? []).join('\n')]);

	/** 空查询时本地兜底：recent 优先 + 字典序（主进程返回为空时用） */
	const localFallbackFiles = useMemo(() => {
		if (parsed.mode !== 'files') {
			return [];
		}
		const f = parsed.filter.trim().toLowerCase();
		const out: FileSearchResultItem[] = [];
		for (const entry of localFileIndex) {
			if (f && !entry.pathLower.includes(f) && !entry.baseLower.includes(f)) {
				continue;
			}
			out.push(entry.item);
			if (out.length >= MAX_FILES) {
				break;
			}
		}
		return out;
	}, [parsed.mode, parsed.filter, localFileIndex]);

	const actionsAll = useMemo((): ActionDef[] => {
		const p = kbdPrimary();
		return [
			{ id: 'goToFile', labelKey: 'quickOpen.action.goToFile', kbd: `${p}P` },
			{ id: 'commands', labelKey: 'quickOpen.action.commands', kbd: isMacPlatform() ? '⌘⇧P' : 'Ctrl+Shift+P', insertPrefix: '>' },
			{ id: 'searchText', labelKey: 'quickOpen.action.searchText', insertPrefix: '%' },
			{ id: 'goToSymbol', labelKey: 'quickOpen.action.goToSymbol', kbd: isMacPlatform() ? '⌘⇧O' : 'Ctrl+Shift+O', insertPrefix: '@' },
			{ id: 'settings', labelKey: 'quickOpen.action.settings' },
			{ id: 'openWorkspace', labelKey: 'quickOpen.action.openWorkspace' },
			{ id: 'archiveSearch', labelKey: 'quickOpen.action.archiveSearch' },
		];
	}, []);

	const filteredFiles = useMemo(() => {
		const filter = parsed.filter;
		if (parsed.mode !== 'files' && parsed.mode !== 'symbol') {
			return [];
		}
		// info 主进程评分结果优先（含 fuzzy 跳跃命中与高亮），空查询或主进程未返回时回落本地兜底
		if (searchFiles && (filter || remoteFileHits.length > 0)) {
			return remoteFileHits
				.map((it) => ({
					path: it.path,
					recent: it.recent ?? false,
					gitChanged: it.gitChanged ?? false,
					labelHighlights: it.labelHighlights,
					descriptionHighlights: it.descriptionHighlights,
				}))
				.slice(0, MAX_FILES);
		}
		return localFallbackFiles
			.map((it) => ({
				path: it.path,
				recent: it.recent ?? false,
				gitChanged: it.gitChanged ?? false,
				labelHighlights: it.labelHighlights,
				descriptionHighlights: it.descriptionHighlights,
			}))
			.slice(0, MAX_FILES);
	}, [parsed.mode, parsed.filter, remoteFileHits, localFallbackFiles, searchFiles]);

	/** 最近项目小写索引（无工作区时文件模式兜底列表） */
	const recentFolderIndex = useMemo(
		() =>
			homeRecentFolders.map((p) => ({
				path: p,
				pathLower: p.toLowerCase(),
				baseLower: fileBasename(p).toLowerCase(),
			})),
		[homeRecentFolders],
	);

	const filteredFolders = useMemo(() => {
		if (workspaceOpen || parsed.mode !== 'files') {
			return [];
		}
		const q = parsed.filter.trim().toLowerCase();
		const out: string[] = [];
		for (const entry of recentFolderIndex) {
			if (q && !entry.pathLower.includes(q) && !entry.baseLower.includes(q)) {
				continue;
			}
			out.push(entry.path);
			if (out.length >= 24) {
				break;
			}
		}
		return out;
	}, [workspaceOpen, parsed.mode, parsed.filter, recentFolderIndex]);

	const topHint = useMemo((): string | null => {
		if (parsed.mode === 'goline') {
			if (parsed.line != null && parsed.line > 0) {
				return t('quickOpen.hint.goToLine', { line: String(parsed.line), file: fileBasename(activeFilePath) || '—' });
			}
			return t('quickOpen.hint.lineNumberExpected');
		}
		if (parsed.mode === 'text') {
			return t('quickOpen.hint.textMode');
		}
		if (parsed.mode === 'symbol') {
			return t('quickOpen.hint.symbolMode');
		}
		return null;
	}, [parsed, t, activeFilePath]);

	/**
	 * 近似结果提示：仅在文件模式、查询非空、搜索已完成且主进程标记近似时展示。
	 * 精确结果（含无命中的精确搜索）不提示；主/参考项目多组结果已聚合，界面只出现一条。
	 */
	const approximateHint = useMemo((): string | null => {
		if (parsed.mode !== 'files' || !workspaceOpen || fileSearchLoading) {
			return null;
		}
		if (!parsed.filter.trim() || !remoteFileApproximate) {
			return null;
		}
		return t('quickOpen.hint.approximate');
	}, [parsed.mode, parsed.filter, workspaceOpen, fileSearchLoading, remoteFileApproximate, t]);

	/** 命令清单小写索引：过滤词只转一次小写，避免每次按键对全量命令重复 toLowerCase */
	const commandIndex = useMemo(
		() => ({
			extension: extensionCommands.map((command) => ({
				command,
				titleLower: command.title.toLowerCase(),
				idLower: command.id.toLowerCase(),
			})),
			explorer: explorerQuickCommands.map((command) => ({
				command,
				labelLower: command.label.toLowerCase(),
				idLower: command.id.toLowerCase(),
			})),
		}),
		[extensionCommands, explorerQuickCommands],
	);

	const navRows = useMemo((): NavRow[] => {
		const out: NavRow[] = [];
		const addActions = (defs: ActionDef[]) => {
			const f = parsed.mode === 'commands' ? parsed.filter.trim().toLowerCase() : '';
			for (const a of defs) {
				const label = t(a.labelKey);
				if (f && !label.toLowerCase().includes(f) && !a.id.toLowerCase().includes(f)) {
					continue;
				}
				out.push({
					kind: 'action',
					id: a.id,
					label,
					kbd: a.kbd,
					insertPrefix: a.insertPrefix,
				});
			}
		};

		if (parsed.mode === 'commands') {
			addActions(actionsAll);
			// info 扩展命令按同一过滤词匹配标题与 id（与内置动作同规则）
			const f = parsed.filter.trim().toLowerCase();
			// info 命令行数有界：过滤后最多渲染 MAX_COMMAND_ROWS 条，避免 10k 命令铺满 DOM
			let commandRows = 0;
			for (const entry of commandIndex.extension) {
				if (commandRows >= MAX_COMMAND_ROWS) {
					break;
				}
				if (f && !entry.titleLower.includes(f) && !entry.idLower.includes(f)) {
					continue;
				}
				const command = entry.command;
				out.push({ kind: 'command', id: command.id, label: command.title, source: command.extensionId });
				commandRows += 1;
			}
			// info 资源管理器命令同样参与标题/id 过滤（禁用项保留展示但不执行）
			for (const entry of commandIndex.explorer) {
				if (commandRows >= MAX_COMMAND_ROWS) {
					break;
				}
				if (f && !entry.labelLower.includes(f) && !entry.idLower.includes(f)) {
					continue;
				}
				const command = entry.command;
				out.push({
					kind: 'explorerCommand',
					id: command.id,
					label: command.label,
					enabled: command.enabled,
					run: command.run,
				});
				commandRows += 1;
			}
			return out;
		}

		if (parsed.mode === 'goline') {
			return out;
		}

		if (parsed.mode === 'text') {
			addActions(actionsAll.filter((a) => a.id === 'searchText'));
			return out;
		}

		if (parsed.mode === 'symbol' && workspaceOpen && searchWorkspaceSymbols) {
			if (!parsed.filter.trim()) {
				addActions(actionsAll);
				return out;
			}
			for (const s of symbolHits.slice(0, MAX_FILES)) {
				out.push({
					kind: 'symbol',
					name: s.name,
					path: s.path,
					line: s.line,
					symKind: s.kind,
					nameHighlights: s.highlights,
				});
			}
			return out;
		}

		const showActions = parsed.mode === 'files' && !parsed.filter;
		if (showActions) {
			addActions(actionsAll);
		}

		if (parsed.mode === 'symbol' || parsed.mode === 'files') {
			if (workspaceOpen) {
				for (const f of filteredFiles) {
					out.push({
						kind: 'file',
						path: f.path,
						recent: f.recent,
						gitChanged: f.gitChanged,
						labelHighlights: f.labelHighlights,
						descriptionHighlights: f.descriptionHighlights,
					});
				}
			} else {
				for (const folder of filteredFolders) {
					out.push({ kind: 'folder', path: folder });
				}
			}
		}

		return out;
	}, [parsed, actionsAll, t, filteredFiles, filteredFolders, workspaceOpen, searchWorkspaceSymbols, symbolHits, commandIndex]);

	useEffect(() => {
		if (!open) {
			return;
		}
		setQuery(initialQuery);
		setSelected(0);
		const id = window.setTimeout(() => inputRef.current?.focus(), 30);
		return () => window.clearTimeout(id);
	}, [open, initialQuery]);

	// info 扩展命令：进入命令模式时拉取一次（面板打开期间清单稳定，切换过滤词本地匹配）
	useEffect(() => {
		if (!open || parsed.mode !== 'commands' || !listExtensionCommands) {
			setExtensionCommands([]);
			return;
		}
		let alive = true;
		void listExtensionCommands()
			.then((items) => {
				if (alive) {
					setExtensionCommands(items);
				}
			})
			.catch(() => {
				if (alive) {
					setExtensionCommands([]);
				}
			});
		return () => {
			alive = false;
		};
	}, [open, parsed.mode, listExtensionCommands]);

	useEffect(() => {
		// info 符号搜索单飞：先中止上一次，再按本次序号发起（旧结果不回填）
		symbolSearchAbortRef.current?.abort();
		symbolSearchAbortRef.current = null;
		const seq = ++symbolSearchSeqRef.current;
		if (!open || parsed.mode !== 'symbol' || !workspaceOpen || !searchWorkspaceSymbols) {
			setSymbolHits([]);
			return;
		}
		const q = parsed.filter.trim();
		if (!q) {
			setSymbolHits([]);
			return;
		}
		const controller = new AbortController();
		symbolSearchAbortRef.current = controller;
		const tid = window.setTimeout(() => {
			void searchWorkspaceSymbols(q)
				.then((items) => {
					if (controller.signal.aborted || seq !== symbolSearchSeqRef.current) {
						return;
					}
					setSymbolHits(items);
				})
				.catch(() => {
					if (controller.signal.aborted || seq !== symbolSearchSeqRef.current) {
						return;
					}
					setSymbolHits([]);
				});
		}, 200);
		return () => {
			window.clearTimeout(tid);
			controller.abort();
			if (symbolSearchAbortRef.current === controller) {
				symbolSearchAbortRef.current = null;
			}
		};
	}, [open, parsed.mode, parsed.filter, workspaceOpen, searchWorkspaceSymbols]);

	/** 文件模式：主进程评分 top-K（防抖 + 单飞取消 + 竞态序号 + loading） */
	useEffect(() => {
		// info 文件搜索单飞：先中止上一次，再按本次序号发起（旧结果不回填）
		fileSearchAbortRef.current?.abort();
		fileSearchAbortRef.current = null;
		const seq = ++fileSearchSeqRef.current;
		if (!open || parsed.mode !== 'files' || !workspaceOpen || !searchFiles) {
			setRemoteFileHits([]);
			setRemoteFileApproximate(false);
			setFileSearchLoading(false);
			return;
		}
		const q = parsed.filter;
		if (!q.trim()) {
			setRemoteFileHits([]);
			setRemoteFileApproximate(false);
			setFileSearchLoading(false);
			return;
		}
		const controller = new AbortController();
		fileSearchAbortRef.current = controller;
		// 新查询发起时先清空上一次的近似标记，避免旧提示与新结果错配
		setRemoteFileApproximate(false);
		setFileSearchLoading(true);
		const tid = window.setTimeout(() => {
			void searchFiles(q, gitChangedPathsRef.current, MAX_FILES, recentFilePathsRef.current)
				.then((result) => {
					if (controller.signal.aborted || seq !== fileSearchSeqRef.current) {
						return;
					}
					setRemoteFileHits(result.items);
					// 字段缺省的旧响应按精确处理（向后兼容）
					setRemoteFileApproximate(result.approximate === true);
					setFileSearchLoading(false);
				})
				.catch(() => {
					if (controller.signal.aborted || seq !== fileSearchSeqRef.current) {
						return;
					}
					setRemoteFileHits([]);
					setRemoteFileApproximate(false);
					setFileSearchLoading(false);
				});
		}, 120);
		return () => {
			window.clearTimeout(tid);
			controller.abort();
			if (fileSearchAbortRef.current === controller) {
				fileSearchAbortRef.current = null;
			}
		};
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, parsed.mode, parsed.filter, workspaceOpen, searchFiles, (gitChangedPaths ?? []).join('\n'), recentFilePaths.join('\n')]);

	useEffect(() => {
		if (selected >= navRows.length) {
			setSelected(navRows.length > 0 ? navRows.length - 1 : 0);
		}
	}, [navRows.length, selected]);

	useEffect(() => {
		const el = rowRefs.current.get(selected);
		el?.scrollIntoView({ block: 'nearest' });
	}, [selected]);

	const openFileWithParsedLine = useCallback(
		(relPath: string) => {
			const ln =
				filteredFiles.length === 1 && parsed.line != null
					? parsed.line
					: lineAppliesToPath(relPath, parsed.filter, parsed.line)
						? parsed.line!
						: undefined;
			if (ln != null) {
				onOpenFile(relPath, ln, ln);
			} else {
				onOpenFile(relPath);
			}
		},
		[filteredFiles.length, onOpenFile, parsed.filter, parsed.line]
	);

	const runRow = useCallback(
		(row: NavRow) => {
			if (row.kind === 'action') {
				if (row.insertPrefix) {
					setQuery(row.insertPrefix);
					setSelected(0);
					return;
				}
				if (row.id === 'settings') {
					onOpenSettings();
					onClose();
					return;
				}
				if (row.id === 'openWorkspace') {
					onOpenWorkspacePicker();
					onClose();
					return;
				}
				if (row.id === 'archiveSearch') {
					onOpenArchiveSearch?.();
					onClose();
					return;
				}
				if (row.id === 'goToFile') {
					setQuery('');
					setSelected(0);
					return;
				}
				if (row.id === 'searchText') {
					onFocusSearchSidebar(parsed.mode === 'text' ? parsed.filter : '');
					onClose();
					return;
				}
			}
			if (row.kind === 'command') {
				onRunExtensionCommand?.(row.id);
				onClose();
				return;
			}
			if (row.kind === 'explorerCommand') {
				// info 禁用命令不执行（保留列表面板打开，便于继续选择其他命令）
				if (!row.enabled) {
					return;
				}
				row.run();
				onClose();
				return;
			}
			if (row.kind === 'symbol') {
				onOpenFile(row.path, row.line, row.line);
				onClose();
				return;
			}
			if (row.kind === 'file') {
				openFileWithParsedLine(row.path);
				onClose();
				return;
			}
			if (row.kind === 'folder') {
				onOpenWorkspaceFolder(row.path);
				onClose();
			}
		},
		[
			onClose,
			onOpenFile,
			onOpenSettings,
			onOpenWorkspaceFolder,
			onOpenWorkspacePicker,
			onOpenArchiveSearch,
			onFocusSearchSidebar,
			onRunExtensionCommand,
			openFileWithParsedLine,
			parsed,
		]
	);

	const onKeyDown = (e: React.KeyboardEvent) => {
		// info 输入法组合期间 Enter/方向键/Esc 属于候选词操作，不触发打开/关闭/移动选中
		if (shouldIgnoreComposerKeyForIme(e)) {
			return;
		}
		if (e.key === 'Escape') {
			e.preventDefault();
			onClose();
			return;
		}
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			setSelected((i) => Math.min(i + 1, Math.max(navRows.length - 1, 0)));
			return;
		}
		if (e.key === 'ArrowUp') {
			e.preventDefault();
			setSelected((i) => Math.max(i - 1, 0));
			return;
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			if (parsed.mode === 'goline' && parsed.line != null && parsed.line > 0) {
				onGoToLine(parsed.line);
				onClose();
				return;
			}
			if (parsed.mode === 'text' && parsed.filter.trim()) {
				onFocusSearchSidebar(parsed.filter.trim());
				onClose();
				return;
			}
			const row = navRows[selected];
			if (row) {
				runRow(row);
				return;
			}
			if (parsed.mode === 'files' && filteredFiles.length === 1) {
				const only = filteredFiles[0];
				if (only) {
					openFileWithParsedLine(only.path);
					onClose();
				}
			}
		}
	};

	if (!open) {
		return null;
	}

	const placeholder = t('quickOpen.placeholder');
	return (
		<div className="ref-quick-open-backdrop" role="presentation" onMouseDown={onClose}>
			<div
				className="ref-quick-open-panel"
				role="dialog"
				aria-label={t('quickOpen.dialogAria')}
				onMouseDown={(e) => e.stopPropagation()}
			>
				<div className="ref-quick-open-input-wrap">
					<input
						ref={inputRef}
						type="text"
						className="ref-quick-open-input"
						placeholder={placeholder}
						aria-label={placeholder}
						value={query}
						onChange={(e) => {
							setQuery(e.target.value);
							setSelected(0);
						}}
						onKeyDown={onKeyDown}
					/>
				</div>
				{topHint ? <div className="ref-quick-open-hint ref-quick-open-hint--top">{topHint}</div> : null}
				{approximateHint ? (
					<div className="ref-quick-open-hint" role="status" aria-live="polite">
						{approximateHint}
					</div>
				) : null}
				<div className="ref-quick-open-list-wrap">
					{fileSearchLoading ? (
						// info 文件搜索进行中：结果区居中展示加载卡片（与设置页获取参数时的 loading 相同）
						<div className="ref-settings-open-loading" role="status" aria-live="polite">
							<span className="ref-settings-open-loading-spinner" aria-hidden />
							<span>{t('search.searching')}</span>
						</div>
					) : navRows.length === 0 && parsed.mode !== 'goline' ? (
						<div className="ref-quick-open-empty">
							{workspaceOpen ? t('quickOpen.emptyNoMatch') : t('quickOpen.emptyNoProjects')}
						</div>
					) : null}
					{!fileSearchLoading && navRows.length > 0 ? (
						<div className="ref-quick-open-list" role="listbox" aria-label={t('quickOpen.listAria')}>
							{navRows.map((row, idx) => {
								const isSel = idx === selected;
								const prev = idx > 0 ? navRows[idx - 1] : undefined;
								const showFileCap =
									workspaceOpen &&
									row.kind === 'file' &&
									(!prev || prev.kind === 'action');
								const showFolderCap =
									!workspaceOpen &&
									row.kind === 'folder' &&
									(!prev || prev.kind === 'action');
								if (row.kind === 'symbol') {
									return (
										<button
											type="button"
											key={`sym-${row.path}-${row.line}-${row.name}-${idx}`}
											ref={(el) => {
												if (el) {
													rowRefs.current.set(idx, el);
												} else {
													rowRefs.current.delete(idx);
												}
											}}
											role="option"
											aria-selected={isSel}
											className={`ref-quick-open-row ref-quick-open-row--symbol ${isSel ? 'is-selected' : ''}`}
											onMouseEnter={() => setSelected(idx)}
											onClick={() => runRow(row)}
										>
											<span className="ref-quick-open-file-icon" aria-hidden>
												<FileTypeIcon fileName={row.path} isDirectory={false} className="ref-quick-open-ft-icon" />
											</span>
											<span className="ref-quick-open-file-text">
												<span className="ref-quick-open-file-name">
													<HighlightedText text={row.name} ranges={row.nameHighlights} />
													<span className="ref-quick-open-line-suffix">
														{' '}
														· {row.symKind}
													</span>
												</span>
												<span className="ref-quick-open-file-dir">
													{row.path}:{row.line}
												</span>
											</span>
										</button>
									);
								}
								if (row.kind === 'command') {
									return (
										<button
											key={`cmd-${row.id}-${idx}`}
											type="button"
											ref={(el) => {
												if (el) {
													rowRefs.current.set(idx, el);
												} else {
													rowRefs.current.delete(idx);
												}
											}}
											role="option"
											aria-selected={isSel}
											className={`ref-quick-open-row ref-quick-open-row--action ${isSel ? 'is-selected' : ''}`}
											onMouseEnter={() => setSelected(idx)}
											onClick={() => runRow(row)}
										>
											<span className="ref-quick-open-row-label">{row.label}</span>
											<kbd className="ref-quick-open-row-kbd">{row.source}</kbd>
										</button>
									);
								}
								if (row.kind === 'explorerCommand') {
									return (
										<button
											key={`excmd-${row.id}-${idx}`}
											type="button"
											ref={(el) => {
												if (el) {
													rowRefs.current.set(idx, el);
												} else {
													rowRefs.current.delete(idx);
												}
											}}
											role="option"
											aria-selected={isSel}
											aria-disabled={!row.enabled}
											disabled={!row.enabled}
											className={`ref-quick-open-row ref-quick-open-row--action ${isSel ? 'is-selected' : ''}`}
											onMouseEnter={() => setSelected(idx)}
											onClick={() => runRow(row)}
										>
											<span className="ref-quick-open-row-label">{row.label}</span>
										</button>
									);
								}
								if (row.kind === 'action') {
									return (
										<button
											key={`a-${row.id}-${idx}`}
											type="button"
											ref={(el) => {
												if (el) {
													rowRefs.current.set(idx, el);
												} else {
													rowRefs.current.delete(idx);
												}
											}}
											role="option"
											aria-selected={isSel}
											className={`ref-quick-open-row ref-quick-open-row--action ${isSel ? 'is-selected' : ''}`}
											onMouseEnter={() => setSelected(idx)}
											onClick={() => runRow(row)}
										>
											<span className="ref-quick-open-row-label">{row.label}</span>
											{row.kbd ? <kbd className="ref-quick-open-row-kbd">{row.kbd}</kbd> : null}
										</button>
									);
								}
								if (row.kind === 'folder') {
									const name = fileBasename(row.path);
									const parent = parentDir(row.path);
									return (
										<Fragment key={`f-${row.path}`}>
											{showFolderCap ? (
												<div className="ref-quick-open-section-cap">{t('quickOpen.recentProjects')}</div>
											) : null}
										<button
											type="button"
											ref={(el) => {
												if (el) {
													rowRefs.current.set(idx, el);
												} else {
													rowRefs.current.delete(idx);
												}
											}}
											role="option"
											aria-selected={isSel}
											className={`ref-quick-open-row ref-quick-open-row--file ${isSel ? 'is-selected' : ''}`}
											onMouseEnter={() => setSelected(idx)}
											onClick={() => runRow(row)}
										>
											<span className="ref-quick-open-file-icon" aria-hidden>
												<FileTypeIcon fileName={name} isDirectory className="ref-quick-open-ft-icon" />
											</span>
											<span className="ref-quick-open-file-text">
												<span className="ref-quick-open-file-name">{name}</span>
												<span className="ref-quick-open-file-dir">{parent || row.path}</span>
											</span>
										</button>
										</Fragment>
									);
								}
								const refSplit = splitReferencePrefix(row.path);
								const base = fileBasename(refSplit ? refSplit.rel : row.path);
								// info 参考条目 description 带项目名前缀（沿用 searchFiles 的 `name • rel` 展示约定）
								const parent = refSplit
									? `${referenceNames?.[refSplit.rootKey] ?? refSplit.rootKey} • ${parentDir(refSplit.rel)}`
									: parentDir(row.path);
								const showLineHint =
									parsed.line != null &&
									parsed.line > 0 &&
									lineAppliesToPath(row.path, parsed.filter, parsed.line);
								return (
									<Fragment key={row.path}>
										{showFileCap ? (
											<div className="ref-quick-open-section-cap">{t('quickOpen.recentlyOpened')}</div>
										) : null}
									<button
										type="button"
										ref={(el) => {
											if (el) {
												rowRefs.current.set(idx, el);
											} else {
												rowRefs.current.delete(idx);
											}
										}}
										role="option"
										aria-selected={isSel}
										className={`ref-quick-open-row ref-quick-open-row--file ${isSel ? 'is-selected' : ''}`}
										onMouseEnter={() => setSelected(idx)}
										onClick={() => runRow(row)}
									>
										<span className="ref-quick-open-file-icon" aria-hidden>
											<FileTypeIcon fileName={base} isDirectory={false} className="ref-quick-open-ft-icon" />
										</span>
										<span className="ref-quick-open-file-text">
											<span className="ref-quick-open-file-name">
												<HighlightedText text={base} ranges={row.labelHighlights} />
												{showLineHint ? <span className="ref-quick-open-line-suffix">:{parsed.line}</span> : null}
											</span>
											<span className="ref-quick-open-file-dir">
												<HighlightedText text={parent} ranges={row.descriptionHighlights} />
											</span>
										</span>
									</button>
									</Fragment>
								);
							})}
						</div>
					) : null}
				</div>
			</div>
		</div>
	);
}
