/**
 * Git 命令日志与进行中操作的模块级 store：
 * 消费主进程 yuna-shell:gitCommand 推送，维护日志条目流与「正在执行的操作集合」。
 * SCM 视图顶部进度条按「可见进度操作集合非空」判定显隐（日志面板消费完整条目流）。
 */
import { useMemo, useSyncExternalStore } from 'react';
import type { GitCommandEventPayload } from '../types/yunaShell';

/** Git 命令日志条目（渲染层快照形状） */
export interface GitLogLine {
	/** 仓库根标识 */
	rootKey: string;
	/** 命令回显 */
	command: string;
	/** 参数数组 */
	args: string[];
	/** 耗时（ms） */
	durationMs: number;
	/** 是否成功（失败条目红色高亮） */
	ok: boolean;
	/** 退出码；spawn 失败为 null */
	exitCode: number | null;
	/** 标准输出原文 */
	stdout: string;
	/** 标准错误原文 */
	stderr: string;
	/** 语义错误码 */
	errorCode?: string;
	/** 时间戳（ms） */
	timestamp: number;
}

/** 进行中操作标识（与主进程命令动作对应） */
export type GitOperationKind =
	| 'stage'
	| 'unstage'
	| 'discard'
	| 'commit'
	| 'push'
	| 'pull'
	| 'fetch'
	| 'sync'
	| 'branch'
	| 'stash'
	| 'cherryPick'
	| 'revert'
	| 'undoCommit'
	| 'other';

/**
 * 会显示进度条的命令特征（子命令 + 选项组合）；
 * 只读探测（status/diff/log/blame/branch 列表等）不进入进度集合，避免面板持续闪烁。
 */
const PROGRESS_COMMAND_PATTERNS: ReadonlyArray<{ kind: GitOperationKind; pattern: RegExp }> = [
	// info undoCommit（reset --soft）必须先于泛化的 unstage（reset）匹配，否则会被误判为取消暂存
	{ kind: 'undoCommit', pattern: /^reset\s+--soft\b/ },
	{ kind: 'unstage', pattern: /^reset\b/ },
	{ kind: 'commit', pattern: /^commit\b/ },
	{ kind: 'push', pattern: /^push\b/ },
	{ kind: 'pull', pattern: /^pull\b/ },
	{ kind: 'fetch', pattern: /^fetch\b/ },
	{ kind: 'branch', pattern: /^switch\b/ },
	{ kind: 'branch', pattern: /^checkout\b/ },
	{ kind: 'branch', pattern: /^branch\b/ },
	{ kind: 'stash', pattern: /^stash\b/ },
	{ kind: 'cherryPick', pattern: /^cherry-pick\b/ },
	{ kind: 'revert', pattern: /^revert\b/ },
	{ kind: 'discard', pattern: /^clean\b/ },
	{ kind: 'discard', pattern: /^checkout\s+--/ },
	{ kind: 'stage', pattern: /^add\b/ },
];

/** 由命令回显判定操作类型；只读命令返回 null（不显示进度） */
export function operationOfCommand(command: string): GitOperationKind | null {
	const text = (command ?? '').trim();
	// info 去掉回显前缀 git 与 -c core.quotepath=false 选项后再匹配
	const args = text.startsWith('git ') ? text.slice(4) : text;
	for (const item of PROGRESS_COMMAND_PATTERNS) {
		if (item.pattern.test(args)) {
			return item.kind;
		}
	}
	return null;
}

/** 渲染层保留的最大日志条数（与主进程环形缓冲上限一致，避免内存无界） */
const MAX_LINES = 500;

/** 仓库 key → 日志条目（按时间升序） */
const linesByRoot = new Map<string, GitLogLine[]>();
/** 仓库 key → 进行中操作键集合（`kind:command` 组合，重复命令并发时互不覆盖） */
const runningByRoot = new Map<string, Set<string>>();

/** 订阅者集合 */
const listeners = new Set<() => void>();
/** 主进程订阅句柄（首次订阅时建立，保证只订阅一次） */
let unsubscribe: (() => void) | null = null;
/** 快照版本号：每次变更自增，保证 useSyncExternalStore 感知引用变化 */
let version = 0;
/** 快照缓存（按版本复用，避免每次渲染新建对象导致无限重渲） */
let snapshot: GitCommandLogSnapshot = buildSnapshot();

/** store 对外快照 */
export interface GitCommandLogSnapshot {
	/** 当前进行中、且需要显示进度的操作键集合（按仓库分组） */
	runningByRoot: Readonly<Record<string, readonly string[]>>;
	/** 日志版本号（仅用于触发订阅者重渲，业务不消费） */
	version: number;
}

/** 构造当前快照（running 映射按仓库分组，引用在版本不变时保持稳定） */
function buildSnapshot(): GitCommandLogSnapshot {
	const running: Record<string, readonly string[]> = {};
	for (const [rootKey, set] of runningByRoot) {
		if (set.size > 0) {
			running[rootKey] = [...set];
		}
	}
	version += 1;
	return { runningByRoot: running, version };
}

/** 通知订阅者并刷新快照 */
function emit(): void {
	snapshot = buildSnapshot();
	for (const listener of listeners) {
		listener();
	}
}

/** 追加一条日志条目（仅 end 阶段落日志：start 无结果信息，单独记录会产生噪声条目） */
function upsertLine(entry: GitCommandEventPayload): void {
	if (entry.phase !== 'end') {
		return;
	}
	const rootKey = entry.rootKey || 'main';
	const list = linesByRoot.get(rootKey) ?? [];
	list.push({
		rootKey,
		command: entry.command ?? '',
		args: entry.args ?? [],
		durationMs: entry.durationMs ?? 0,
		ok: entry.ok !== false,
		exitCode: entry.exitCode ?? null,
		stdout: entry.stdout ?? '',
		stderr: entry.stderr ?? '',
		errorCode: entry.errorCode,
		timestamp: entry.timestamp ?? Date.now(),
	});
	if (list.length > MAX_LINES) {
		list.splice(0, list.length - MAX_LINES);
	}
	linesByRoot.set(rootKey, list);
}

/** 维护进行中操作集合（start 加入、end 移除） */
function trackRunning(entry: GitCommandEventPayload): void {
	const rootKey = entry.rootKey || 'main';
	const kind = operationOfCommand(entry.command ?? '');
	// info 只读命令不进集合；start 阶段先按整条命令占位，end 阶段按回显精确释放
	if (!kind) {
		return;
	}
	const set = runningByRoot.get(rootKey) ?? new Set<string>();
	const key = `${kind}:${entry.command ?? ''}`;
	if (entry.phase === 'start') {
		set.add(key);
	} else {
		set.delete(key);
	}
	if (set.size === 0) {
		runningByRoot.delete(rootKey);
	} else {
		runningByRoot.set(rootKey, set);
	}
}

/** 处理一条主进程推送（幂等：重复回放同一序列结果一致） */
export function applyGitCommandEvent(entry: GitCommandEventPayload): void {
	if (!entry || (!entry.command && !entry.phase)) {
		return;
	}
	upsertLine(entry);
	trackRunning(entry);
	emit();
}

/** 拉取主进程历史日志（首屏与重开面板时补齐，追加到 store） */
export function mergeGitLogLines(entries: GitCommandEventPayload[]): void {
	if (!Array.isArray(entries) || entries.length === 0) {
		return;
	}
	for (const entry of entries) {
		const rootKey = entry.rootKey || 'main';
		const list = linesByRoot.get(rootKey) ?? [];
		// info 仅补齐 store 中缺失的尾部条目，已有实时流不重复写入
		if (list.some((l) => l.timestamp === entry.timestamp && l.command === entry.command)) {
			continue;
		}
		linesByRoot.set(
			rootKey,
			[...list, {
				rootKey,
				command: entry.command ?? '',
				args: entry.args ?? [],
				durationMs: entry.durationMs ?? 0,
				ok: entry.ok !== false,
				exitCode: entry.exitCode ?? null,
				stdout: entry.stdout ?? '',
				stderr: entry.stderr ?? '',
				errorCode: entry.errorCode,
				timestamp: entry.timestamp ?? Date.now(),
			}].slice(-MAX_LINES),
		);
	}
	emit();
}

/** 清空 store 中某仓库（缺省全部）的日志（清空按钮：主进程与渲染层同步清） */
export function resetGitCommandLog(rootKey?: string): void {
	if (rootKey) {
		linesByRoot.delete(rootKey);
	} else {
		linesByRoot.clear();
	}
	emit();
}

/** 读取某仓库的日志快照（面板渲染用；返回升序副本） */
export function getGitLogLines(rootKey: string): GitLogLine[] {
	return [...(linesByRoot.get(rootKey) ?? [])];
}

/** 外部 store 订阅（useSyncExternalStore 协议；首次订阅时建立主进程通道） */
function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	if (!unsubscribe) {
		const shell = typeof window !== 'undefined' ? window.yunaShell : undefined;
		unsubscribe = shell?.subscribeGitCommand?.(applyGitCommandEvent) ?? null;
	}
	return () => {
		listeners.delete(listener);
	};
}

/** Git 命令日志与进行中操作 hook：返回快照与读取函数 */
export function useGitCommandLog(): {
	/** 进行中且需要显示进度的操作键集合（按仓库分组） */
	runningByRoot: Readonly<Record<string, readonly string[]>>;
	/** store 版本号（每次日志变更自增，供面板 memo 依赖触发重算） */
	version: number;
	/** 读取指定仓库日志条目（升序） */
	getLines: (rootKey: string) => GitLogLine[];
} {
	const store = useSyncExternalStore(subscribe, () => snapshot);
	return useMemo(
		() => ({ runningByRoot: store.runningByRoot, version: store.version, getLines: getGitLogLines }),
		[store]
	);
}

/** 判定某仓库当前是否有需要显示进度的操作（非空集合即显示，结束侧由组件做防抖） */
export function hasVisibleProgress(runningByRoot: Readonly<Record<string, readonly string[]>>): boolean {
	return Object.values(runningByRoot).some((list) => list.length > 0);
}

/** Git 日志面板展开态 store：供跨组件（如错误提示的「打开 Git 日志」）驱动面板展开 */
let panelExpanded = false;
const panelListeners = new Set<() => void>();
let panelSnapshot = false;

/** 面板展开态变更通知 */
function emitPanel(): void {
	panelSnapshot = panelExpanded;
	for (const listener of panelListeners) {
		listener();
	}
}

/** 面板展开态外部订阅 */
function subscribePanel(listener: () => void): () => void {
	panelListeners.add(listener);
	return () => {
		panelListeners.delete(listener);
	};
}

const getPanelSnapshot = (): boolean => panelSnapshot;

/** 展开 Git 日志面板（错误提示动作「打开 Git 日志」调用） */
export function expandGitLogPanel(): void {
	if (panelExpanded) {
		return;
	}
	panelExpanded = true;
	emitPanel();
}

/** 折叠 Git 日志面板 */
export function collapseGitLogPanel(): void {
	if (!panelExpanded) {
		return;
	}
	panelExpanded = false;
	emitPanel();
}

/** Git 日志面板展开态 hook */
export function useGitLogPanelExpanded(): boolean {
	return useSyncExternalStore(subscribePanel, getPanelSnapshot);
}

/**
 * 某仓库某类操作是否正在执行（按钮级 loading 判定数据源）。
 * 返回判定函数，依赖运行中集合的引用，故集合变化即触发重渲。
 */
export function useGitOperationRunning(rootKey: string): (kind: GitOperationKind) => boolean {
	const { runningByRoot } = useGitCommandLog();
	const keys = runningByRoot[rootKey] ?? EMPTY_KEYS;
	return useMemo(() => {
		const set = new Set<string>(keys.map((k) => k.split(':')[0]));
		return (kind: GitOperationKind) => set.has(kind);
	}, [keys]);
}

/** 空集合常量（避免每次渲染新建数组/对象导致重渲） */
const EMPTY_KEYS: readonly string[] = [];
