/**
 * explorerUndoJournal — 资源管理器撤销/重做日志（模块级单例，非 React state）。
 *
 * 写操作成功后由记录器写入逆动作；键盘撤销/重做按后进先出执行。
 * 容量上限 20 条，新操作写入时清空重做栈；工作区切换由树组件调用 clear 清空。
 */

/** 可撤销操作类型 */
export type ExplorerUndoEntryKind = 'create' | 'rename' | 'move' | 'copy' | 'import';

/** 单条撤销日志（undo/redo 返回是否执行成功） */
export type ExplorerUndoEntry = {
	/** 递增条目 id（日志内部使用） */
	id: number;
	/** 操作类型（用于展示与调试） */
	kind: ExplorerUndoEntryKind;
	/** 条目归属根键 */
	rootKey: string;
	/** 展示名（成功提示用） */
	label: string;
	/** 本条操作影响的条目数（批量撤销确认判定用） */
	itemCount?: number;
	/** 逆动作：返回是否成功 */
	undo: () => Promise<boolean>;
	/** 正向重做：返回是否成功 */
	redo: () => Promise<boolean>;
};

/** 写入日志的条目（id 由日志分配） */
export type ExplorerUndoEntryInput = Omit<ExplorerUndoEntry, 'id'>;

/** 撤销/重做执行结果状态 */
export type ExplorerUndoStatus = 'done' | 'empty' | 'busy' | 'failed';

/** 撤销/重做执行结果（label 供调用方提示） */
export type ExplorerUndoOutcome = {
	/** 执行状态 */
	status: ExplorerUndoStatus;
	/** 条目展示名（空栈/重入时缺省） */
	label?: string;
};

/** 撤销/重做日志快照（菜单可用性与标签展示数据源，引用在变更时才更新） */
export type ExplorerUndoJournalSnapshot = {
	/** 撤销栈是否非空 */
	canUndo: boolean;
	/** 重做栈是否非空 */
	canRedo: boolean;
	/** 撤销栈条目数 */
	undoCount: number;
	/** 重做栈条目数 */
	redoCount: number;
	/** 下一条可撤销条目展示名 */
	undoLabel: string | null;
	/** 下一条可重做条目展示名 */
	redoLabel: string | null;
};

/** 日志变更订阅回调（快照经 getExplorerUndoJournalSnapshot 读取） */
export type ExplorerUndoJournalListener = () => void;

/** 日志容量上限 */
const MAX_ENTRIES = 20;

/** 条目 id 自增计数 */
let nextEntryId = 1;

/** 撤销栈（栈顶为最近一次操作） */
let undoStack: ExplorerUndoEntry[] = [];

/** 重做栈（栈顶为最近一次撤销） */
let redoStack: ExplorerUndoEntry[] = [];

/** 撤销/重做执行中标记（防重入） */
let inFlight = false;

/** 日志代次（clear 递增，用于丢弃执行中的过期结果） */
let generation = 0;

/** 快照订阅者集合 */
const journalListeners = new Set<ExplorerUndoJournalListener>();

/** 根据双栈构造快照 */
function buildSnapshot(): ExplorerUndoJournalSnapshot {
	const undoEntry = undoStack[undoStack.length - 1] ?? null;
	const redoEntry = redoStack[redoStack.length - 1] ?? null;
	return {
		canUndo: undoEntry !== null,
		canRedo: redoEntry !== null,
		undoCount: undoStack.length,
		redoCount: redoStack.length,
		undoLabel: undoEntry?.label ?? null,
		redoLabel: redoEntry?.label ?? null,
	};
}

/** 当前快照（订阅方读取；引用仅在栈变更时更新） */
let journalSnapshot: ExplorerUndoJournalSnapshot = buildSnapshot();

/** 重建快照并通知订阅者（栈内容变更后调用） */
function publishSnapshot(): void {
	journalSnapshot = buildSnapshot();
	for (const listener of [...journalListeners]) {
		listener();
	}
}

/** 读取当前日志快照（菜单可用性与标签展示用） */
export function getExplorerUndoJournalSnapshot(): ExplorerUndoJournalSnapshot {
	return journalSnapshot;
}

/** 订阅日志变更（返回取消订阅函数） */
export function subscribeExplorerUndoJournal(listener: ExplorerUndoJournalListener): () => void {
	journalListeners.add(listener);
	return () => {
		journalListeners.delete(listener);
	};
}

/** 是否存在可撤销条目 */
export function canUndoExplorerAction(): boolean {
	return undoStack.length > 0;
}

/** 是否存在可重做条目 */
export function canRedoExplorerAction(): boolean {
	return redoStack.length > 0;
}

/** 读取下一条可撤销条目（确认弹窗展示用；空栈返回 null） */
export function peekExplorerUndoEntry(): ExplorerUndoEntry | null {
	return undoStack[undoStack.length - 1] ?? null;
}

/** 读取下一条可重做条目（确认弹窗展示用；空栈返回 null） */
export function peekExplorerRedoEntry(): ExplorerUndoEntry | null {
	return redoStack[redoStack.length - 1] ?? null;
}

/**
 * 写入一条可撤销日志：清空重做栈并按容量淘汰最旧条目。
 * 撤销/重做执行期间写入会被丢弃，避免并发操作破坏栈一致性。
 * @param entry 日志条目（id 由日志分配）
 */
export function pushExplorerUndoEntry(entry: ExplorerUndoEntryInput): void {
	if (inFlight) {
		return;
	}
	undoStack.push({ ...entry, id: nextEntryId++ });
	if (undoStack.length > MAX_ENTRIES) {
		undoStack = undoStack.slice(undoStack.length - MAX_ENTRIES);
	}
	redoStack = [];
	publishSnapshot();
}

/**
 * 撤销最近一次操作：成功后压入重做栈；失败还原条目便于重试。
 * @returns 执行结果
 */
export async function undoExplorerAction(): Promise<ExplorerUndoOutcome> {
	if (inFlight) {
		return { status: 'busy' };
	}
	const entry = undoStack.pop();
	if (!entry) {
		return { status: 'empty' };
	}
	/** 执行前代次（工作区切换后结果作废） */
	const gen = generation;
	inFlight = true;
	try {
		const ok = await entry.undo();
		if (gen !== generation) {
			return { status: 'empty' };
		}
		if (!ok) {
			undoStack.push(entry);
			return { status: 'failed', label: entry.label };
		}
		redoStack.push(entry);
		return { status: 'done', label: entry.label };
	} catch {
		if (gen === generation) {
			undoStack.push(entry);
		}
		return { status: 'failed', label: entry.label };
	} finally {
		inFlight = false;
		publishSnapshot();
	}
}

/**
 * 重做最近一次撤销：成功后回到撤销栈；失败还原条目便于重试。
 * @returns 执行结果
 */
export async function redoExplorerAction(): Promise<ExplorerUndoOutcome> {
	if (inFlight) {
		return { status: 'busy' };
	}
	const entry = redoStack.pop();
	if (!entry) {
		return { status: 'empty' };
	}
	/** 执行前代次（工作区切换后结果作废） */
	const gen = generation;
	inFlight = true;
	try {
		const ok = await entry.redo();
		if (gen !== generation) {
			return { status: 'empty' };
		}
		if (!ok) {
			redoStack.push(entry);
			return { status: 'failed', label: entry.label };
		}
		undoStack.push(entry);
		return { status: 'done', label: entry.label };
	} catch {
		if (gen === generation) {
			redoStack.push(entry);
		}
		return { status: 'failed', label: entry.label };
	} finally {
		inFlight = false;
		publishSnapshot();
	}
}

/** 清空撤销/重做日志（工作区切换时调用；执行中的结果按代次丢弃） */
export function clearExplorerUndoJournal(): void {
	generation += 1;
	undoStack = [];
	redoStack = [];
	publishSnapshot();
}
