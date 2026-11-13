import type { Dispatch, SetStateAction } from 'react';
import type { EditorTab } from '../components/editor/EditorTabBar';
import { normalizeWorkspaceRelPath } from '../utils/agentFileChangesFromGit';
import {
	displayNameFor,
	fileIdFor,
	MAIN_ROOT_KEY,
	parseFileId,
	type YunaFolder,
} from '../utils/workspaceFolders';
import type { EditorInlineDiffState } from './useEditorTabs';
import type { TFunction } from '../i18n';
import type {
	ExplorerClipboardItem,
	ExplorerImportOptions,
	ExplorerPasteResult,
} from '../explorer/types';
import { isReadonlyByGlobs, type ExplorerReadonlyGlobs } from '../explorer/explorerReadonly';
import { createExplorerUndoRecorder } from '../explorer/explorerUndoRecorder';
import { translateFsError } from '../explorer/fsErrorText';
import { readOverwriteNames } from '../explorer/importOverwrite';
import type { ExplorerDeleteBatchResult } from '../explorer/deleteDetails';
import {
	resolveIncrementalName,
	type IncrementalNamingMode,
} from '../../../../../../../shared/ide/incrementalNaming';

export type CreateExplorerMutationsParams = {
	shell: NonNullable<Window['yunaShell']>;
	t: TFunction;
	/** 本树所属根键（缺省主项目） */
	rootKey?: string;
	/** 多根 folder 列表（joinAbs 与 tab 消歧用） */
	folders: YunaFolder[];
	/** 主项目根绝对路径（主树 joinAbs 用） */
	workspace: string;
	/** 操作失败提示（与主树动作集共用 toast 通道） */
	notifyError: (msg: string) => void;
	/** 操作成功提示（导入/移动完成后的轻反馈，绿色 toast） */
	notifyInfo: (msg: string) => void;
	/** 重名增量命名策略（缺省 simple；禁用时重名直接报冲突） */
	incrementalNaming?: IncrementalNamingMode;
	/** 只读 glob 配置（files.readonlyInclude/readonlyExclude；写操作前门禁） */
	readonlyGlobs?: ExplorerReadonlyGlobs;

	// editor tabs 同步
	setOpenTabs: Dispatch<SetStateAction<EditorTab[]>>;
	activeTabId: string | null;
	setActiveTabId: (id: string | null) => void;
	filePath: string;
	setFilePath: (path: string) => void;
	setEditorValue: Dispatch<SetStateAction<string>>;
	// 内联 diff 按路径键控的状态更新（目录重命名/移动时同步其下子文件条目）
	setEditorInlineDiffByPath: Dispatch<SetStateAction<Record<string, EditorInlineDiffState>>>;

	refreshGit: () => void | Promise<unknown>;
};

/** 跳过原因 → i18n 键（未知原因回落通用文案） */
const IMPORT_SKIPPED_REASON_KEYS: Record<string, string> = {
	'network-path': 'explorer.skippedReason.network-path',
	'name-conflict': 'explorer.skippedReason.name-conflict',
	'name-unavailable': 'explorer.skippedReason.name-unavailable',
	'path-not-found': 'explorer.skippedReason.path-not-found',
	'invalid-copy-target': 'explorer.skippedReason.invalid-copy-target',
	'invalid-entry-name': 'explorer.skippedReason.invalid-entry-name',
	'same-path': 'explorer.skippedReason.same-path',
};

/** 汇总导入跳过原因（按原因计数并本地化，未知原因归入通用项） */
function summarizeSkippedReasons(skipped: ReadonlyArray<{ reason: string }>, t: TFunction): string {
	/** 原因键 → 数量 */
	const counts = new Map<string, number>();
	for (const item of skipped) {
		const key = IMPORT_SKIPPED_REASON_KEYS[item.reason] ?? 'explorer.skippedReason.other';
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return [...counts.entries()]
		.map(([key, count]) => t(key, { count }))
		.join(t('explorer.skippedReasonSeparator'));
}

/** 本根目录拼接子项相对路径（根目录为空串时不带前导斜杠） */
function childRelOf(destDirRel: string, name: string): string {
	return destDirRel ? `${destDirRel}/${name}` : name;
}

/** 资源管理器写操作集（新建/重命名/粘贴/删除 + 打开标签同步） */
export type ExplorerMutations = {
	createEntry: (parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 导入仓外（操作系统）条目到目标目录：复制语义，重名自动增量命名；部分成功也返回 true */
	importEntries: (destDirRel: string, absPaths: string[], options?: ExplorerImportOptions) => Promise<boolean>;
	/** 仓内拖拽移动条目到目标目录：剪切粘贴语义（重名自动增量命名 + 打开标签路径同步） */
	moveEntries: (destDirRel: string, items: ExplorerClipboardItem[]) => Promise<boolean>;
	rename: (rel: string, isDir: boolean, nextName: string) => Promise<boolean>;
	/** 粘贴剪贴板条目：返回明细结果（ok/moved/copied/failed），部分成功也记录已完成部分的撤销 */
	pasteEntries: (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>
	) => Promise<ExplorerPasteResult>;
	trashEntries: (rels: string[]) => Promise<boolean>;
	/** 移到回收站并返回逐项结果（降级永久删除时只重试失败项用） */
	trashEntriesDetailed: (rels: string[]) => Promise<ExplorerDeleteBatchResult>;
	deletePermanentEntries: (rels: string[]) => Promise<boolean>;
	/** 永久删除并返回逐项结果 */
	deletePermanentDetailed: (rels: string[]) => Promise<ExplorerDeleteBatchResult>;
	/** 相对路径 → 本根绝对路径 */
	joinAbs: (rel: string) => string;
	/** 相对路径只读判定（文件/目录；供原生粘贴等入口在发起写请求前复用） */
	isReadonlyRel: (rel: string, isDirectory?: boolean) => boolean;
};

/** 路径归一化（反斜杠 → 正斜杠） */
function normPath(p: string): string {
	return p.replace(/\\/g, '/');
}

/**
 * 资源管理器写操作集工厂（纯函数，无 hooks——主树 useMemo 包裹复用，参考树直接调用）。
 *
 * 按本树 rootKey 泛化：主树（MAIN_ROOT_KEY）与参考树共用同一实现；
 * 标签同步仅作用于本根的 tab（tab.rootKey 匹配），重命名/移动/删除后保持编辑器状态一致。
 */
export function createExplorerMutations(params: CreateExplorerMutationsParams): ExplorerMutations {
	const {
		shell,
		t,
		rootKey,
		folders,
		workspace,
		notifyError,
		notifyInfo,
		incrementalNaming = 'simple',
		setOpenTabs,
		activeTabId,
		setActiveTabId,
		filePath,
		setFilePath,
		setEditorValue,
		setEditorInlineDiffByPath,
		refreshGit,
		readonlyGlobs,
	} = params;
	const effectiveRootKey = rootKey && rootKey !== MAIN_ROOT_KEY ? rootKey : MAIN_ROOT_KEY;
	const isMain = effectiveRootKey === MAIN_ROOT_KEY;
	/** 只读门禁判定（未配置只读 glob 时一律放行） */
	const isReadonlyRel = (rel: string, isDirectory = false): boolean =>
		readonlyGlobs ? isReadonlyByGlobs(rel, isDirectory, readonlyGlobs) : false;

	/** 本根目录绝对路径（join 相对路径用） */
	const joinAbs = (rel: string): string => {
		if (!isMain) {
			const folder = folders.find((f) => f.rootKey === effectiveRootKey);
			if (folder) {
				const root = folder.absPath.replace(/\\/g, '/').replace(/\/$/, '');
				const sub = rel.replace(/\\/g, '/').replace(/^\//, '');
				return `${root}/${sub}`;
			}
		}
		const root = workspace.replace(/\\/g, '/').replace(/\/$/, '');
		const sub = rel.replace(/\\/g, '/').replace(/^\//, '');
		return `${root}/${sub}`;
	};

	/** fs 通道 options（参考根透传 rootKey） */
	const rootOptions = isMain ? undefined : { rootKey: effectiveRootKey };

	/** 本根 tab 谓词：仅同步属于本根的标签 */
	const tabInRoot = (tab: EditorTab) => (tab.rootKey ?? MAIN_ROOT_KEY) === effectiveRootKey;

	/** 单条路径重映射：条目本身精确匹配；目录时其下子路径按前缀映射 */
	const remapOne = (p: string, oldRel: string, newRel: string, isDir: boolean): string | null => {
		const np = normPath(p);
		const old = normPath(oldRel).replace(/\/+$/, '');
		const nw = normPath(newRel).replace(/\/+$/, '');
		if (np === old) {
			return nw;
		}
		const oldPrefix = `${old}/`;
		if (isDir && np.startsWith(oldPrefix)) {
			return `${nw}/${np.slice(oldPrefix.length)}`;
		}
		return null;
	};

	/** 批量重映射事件应用后同步：打开标签 / 活动标签 / 当前编辑路径 / 内联 diff 键 */
	const applyRemap = (pairs: Array<{ rel: string; newRel: string; isDir: boolean }>) => {
		setOpenTabs((prev) =>
			prev.map((tab) => {
				if (!tabInRoot(tab)) {
					return tab;
				}
				for (const p of pairs) {
					const mapped = remapOne(tab.filePath, p.rel, p.newRel, p.isDir);
					if (mapped != null) {
						const next: EditorTab = { ...tab, filePath: mapped, id: fileIdFor(effectiveRootKey, mapped) };
						if (!isMain) {
							next.displayName = displayNameFor(folders, effectiveRootKey, mapped);
						}
						return next;
					}
				}
				return tab;
			})
		);
		// 活动标签 id 由路径派生：解析后仅本根 remap
		const parsed = activeTabId != null ? parseFileId(activeTabId, folders) : null;
		if (parsed && (parsed.rootKey ?? MAIN_ROOT_KEY) === effectiveRootKey) {
			for (const p of pairs) {
				const mapped = remapOne(parsed.rel, p.rel, p.newRel, p.isDir);
				if (mapped != null) {
					setActiveTabId(fileIdFor(effectiveRootKey, mapped));
					break;
				}
			}
		}
		// 当前编辑器路径同步（保存落盘依赖该状态）
		for (const p of pairs) {
			const mapped = remapOne(filePath.trim(), p.rel, p.newRel, p.isDir);
			if (mapped != null) {
				setFilePath(mapped);
				break;
			}
		}
		// 内联 diff 状态按路径键控：仅主根编辑器使用，参考树跳过同步
		if (isMain) {
			setEditorInlineDiffByPath((prev) => {
				let changed = false;
				const nextMap: Record<string, EditorInlineDiffState> = {};
				for (const [key, state] of Object.entries(prev)) {
					let mapped: string | null = null;
					for (const p of pairs) {
						mapped = remapOne(key, p.rel, p.newRel, p.isDir);
						if (mapped != null) {
							break;
						}
					}
					if (mapped == null) {
						nextMap[key] = state;
						continue;
					}
					changed = true;
					const newKey = normalizeWorkspaceRelPath(mapped);
					nextMap[newKey] = { ...state, filePath: newKey };
				}
				return changed ? nextMap : prev;
			});
		}
	};

	/** 批量删除后同步：过滤本根相关标签并自动选中相邻标签 */
	const applyRemoval = (rels: string[]) => {
		const removed = rels.map((rel) => normPath(rel).replace(/\/+$/, ''));
		const isRemoved = (p: string) => removed.some((r) => p === r || p.startsWith(`${r}/`));
		const curActive = activeTabId;
		setOpenTabs((prev) => {
			const next = prev.filter((tab) => !tabInRoot(tab) || !isRemoved(normPath(tab.filePath)));
			const activeGone = curActive != null && !next.some((tab) => tab.id === curActive);
			if (activeGone) {
				const oldIdx = prev.findIndex((tab) => tab.id === curActive);
				const pick = next[Math.min(oldIdx, Math.max(0, next.length - 1))] ?? null;
				queueMicrotask(() => {
					setActiveTabId(pick?.id ?? null);
					if (pick) {
						setFilePath(pick.filePath);
						void (async () => {
							try {
								const rr = (await shell.invoke('fs:readFile', pick.filePath, rootOptions)) as {
									ok?: boolean;
									content?: string;
								};
								if (rr.ok && rr.content !== undefined) {
									setEditorValue(rr.content);
								}
							} catch {
								setEditorValue('');
							}
						})();
					} else {
						setFilePath('');
						setEditorValue('');
					}
				});
			}
			return next;
		});
	};

	/**
	 * 可逆操作记录器：写操作整体成功后写入撤销日志。
	 * 删除类操作（回收站/永久删除）无法可靠还原，因此不记录，Ctrl+Z 不撤销删除。
	 */
	const undoRecorder = createExplorerUndoRecorder({
		shell,
		t,
		rootKey: effectiveRootKey,
		rootOptions,
		notifyError,
		notifyInfo,
		refreshGit,
		remapTabs: applyRemap,
		removeTabs: applyRemoval,
	});

	/** 创建条目（文件/文件夹；支持多级路径） */
	const createEntry = async (parentRel: string, name: string, kind: 'file' | 'dir'): Promise<boolean> => {
		const full = parentRel ? `${parentRel}/${name}` : name;
		// info 只读门禁：目标目录或新建条目命中只读规则时拒绝下发
		if (isReadonlyRel(full, kind === 'dir') || (parentRel !== '' && isReadonlyRel(parentRel, true))) {
			notifyError(t('explorer.errTargetReadonly'));
			return false;
		}
		const r = (await shell.invoke('fs:createEntry', full, kind, rootOptions)) as {
			ok?: boolean;
			error?: string;
		};
		if (!r?.ok) {
			notifyError(translateFsError(t, r?.error, 'explorer.errCreate', 'generic'));
			return false;
		}
		// info 成功后记录逆动作（撤销=删除新条目，重做=按原路径重建）
		undoRecorder.recordCreate(parentRel, name, kind);
		await refreshGit();
		return true;
	};

	/** 重命名条目（同目录内） */
	const rename = async (rel: string, isDir: boolean, nextName: string): Promise<boolean> => {
		const next = nextName.trim();
		if (next === '') {
			return false;
		}
		// info 只读门禁：条目本身命中只读规则时拒绝重命名
		if (isReadonlyRel(rel, isDir)) {
			notifyError(t('explorer.errTargetReadonly'));
			return false;
		}
		const r = (await shell.invoke('fs:renameEntry', rel, next, rootOptions)) as {
			ok?: boolean;
			newRel?: string;
			error?: string;
		};
		if (!r?.ok) {
			notifyError(translateFsError(t, r?.error, 'explorer.errRename', 'generic'));
			return false;
		}
		applyRemap([{ rel, newRel: r.newRel ?? rel, isDir }]);
		// info 成功后记录逆动作（撤销=改回原名，重做=再改新名）
		undoRecorder.recordRename(rel, r.newRel ?? rel, isDir);
		await refreshGit();
		return true;
	};

	/** 重名增量命名（按设置策略；disabled 时返回 null 由调用方报冲突） */
	const nextAvailableName = (name: string, taken: ReadonlySet<string>): string | null =>
		resolveIncrementalName(name, taken, incrementalNaming);

	/**
	 * 粘贴剪贴板条目（copy 复制 / cut 移动；重名时自动增量命名重试）。
	 * 单条失败即停止后续条目，但已完成部分照常同步标签并记录一条撤销（逆动作仅覆盖已完成条目）。
	 */
	const pasteEntries = async (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>
	): Promise<ExplorerPasteResult> => {
		// info 只读门禁：目标目录命中只读规则时拒绝粘贴
		if (isReadonlyRel(destDirRel, true)) {
			return { ok: false, moved: [], copied: [], failed: items.map((item) => item.rel), errorCode: 'path-readonly' };
		}
		// info 剪切会移除源条目：源侧只读必须拦截；复制只读取源内容，允许放行
		if (mode === 'cut' && items.some((item) => isReadonlyRel(item.rel, item.isDir))) {
			return { ok: false, moved: [], copied: [], failed: items.map((item) => item.rel), errorCode: 'source-readonly' };
		}
		// info 目标目录已有条目名集合（重名增量命名基准）
		const destList = (await shell.invoke('fs:listDir', destDirRel, rootOptions)) as {
			ok?: boolean;
			entries?: Array<{ name: string }>;
		};
		const taken = new Set((destList?.entries ?? []).map((e) => e.name));
		const movedPairs: Array<{ rel: string; newRel: string; isDir: boolean }> = [];
		const copiedPairs: Array<{ rel: string; newRel: string; isDir: boolean }> = [];
		/** 未完成的源相对路径（单条失败 + 其后未处理条目） */
		const failed: string[] = [];
		/** 首个失败原因（调用方统一映射文案） */
		let errorCode: string | undefined;
		/** 批量结果：冲突或单条失败即停止，但已完成的剪切条目仍同步标签 */
		let ok = true;
		for (let index = 0; index < items.length; index++) {
			const item = items[index];
			const base = normPath(item.rel).split('/').pop() ?? item.rel;
			let nextName = nameOverrides[item.rel] ?? base;
			const channel = mode === 'copy' ? 'fs:copyEntry' : 'fs:moveEntry';
			let r = (await shell.invoke(channel, item.rel, destDirRel, nextName, rootOptions)) as {
				ok?: boolean;
				rel?: string;
				error?: string;
			};
			if (!r?.ok && r?.error === 'destination exists') {
				const resolved = nextAvailableName(nextName, taken);
				if (resolved == null) {
					errorCode = 'name-conflict';
					ok = false;
				} else {
					nextName = resolved;
					r = (await shell.invoke(channel, item.rel, destDirRel, nextName, rootOptions)) as {
						ok?: boolean;
						rel?: string;
						error?: string;
					};
				}
			}
			if (ok && !r?.ok) {
				errorCode = r?.error ?? 'unknown';
				ok = false;
			}
			if (!ok) {
				// 失败条目与其后未处理条目一并记为未完成，供调用方重试或提示
				for (let rest = index; rest < items.length; rest++) {
					failed.push(items[rest].rel);
				}
				break;
			}
			taken.add(nextName);
			/** 本次条目落点相对路径 */
			const landedRel = r.rel ?? childRelOf(destDirRel, nextName);
			if (mode === 'cut') {
				movedPairs.push({ rel: item.rel, newRel: landedRel, isDir: item.isDir });
			} else {
				copiedPairs.push({ rel: item.rel, newRel: landedRel, isDir: item.isDir });
			}
		}
		if (movedPairs.length > 0) {
			applyRemap(movedPairs);
		}
		// info 已完成部分单独记录一条撤销：部分失败时可回滚已移动/已复制的条目（逆动作只含已完成项）
		if (mode === 'cut' && movedPairs.length > 0) {
			undoRecorder.recordMove(movedPairs);
		}
		if (mode === 'copy' && copiedPairs.length > 0) {
			undoRecorder.recordCopy(copiedPairs);
		}
		await refreshGit();
		return {
			ok,
			moved: movedPairs.map((pair) => pair.newRel),
			copied: copiedPairs.map((pair) => pair.newRel),
			failed,
			...(errorCode ? { errorCode } : {}),
		};
	};

	/**
	 * 导入仓外（操作系统拖入）条目到目标目录：一律复制，重名由主进程按增量命名避让。
	 * 逐项独立成败：全部失败按失败反馈，部分成功按计数反馈，不清空用户操作意图。
	 */
	const importEntries = async (
		destDirRel: string,
		absPaths: string[],
		options?: ExplorerImportOptions
	): Promise<boolean> => {
		// info 空源不发起请求（主进程会以 invalid-import-payload 拒绝，属调用侧错误）
		if (absPaths.length === 0) {
			return false;
		}
		// info 只读门禁：目标目录命中只读规则时拒绝导入
		if (isReadonlyRel(destDirRel, true)) {
			notifyError(t('explorer.errTargetReadonly'));
			return false;
		}
		// info 覆盖白名单：仅确认弹窗展示过的冲突名允许替换，其余保持增量命名/跳过语义
		const overwriteNames = readOverwriteNames(options);
		const r = (await shell.invoke('fs:importEntries', {
			absPaths,
			destDirRel,
			incrementalNaming,
			...(overwriteNames.length > 0 ? { overwriteNames } : {}),
			...(rootOptions ? rootOptions : {}),
		})) as {
			ok?: boolean;
			imported?: Array<{ name: string; rel: string; isDir?: boolean; overwritten?: boolean }>;
			skipped?: Array<{ name: string; reason: string }>;
			error?: string;
		};
		if (!r?.ok) {
			notifyError(translateFsError(t, r?.error, 'explorer.errImport', 'generic'));
			return false;
		}
		const imported = r.imported ?? [];
		const skipped = r.skipped ?? [];
		/** 跳过原因汇总（按原因计数并本地化，向用户说明未导入的具体缘由） */
		const skippedReasons = skipped.length > 0 ? summarizeSkippedReasons(skipped, t) : '';
		if (imported.length === 0) {
			notifyError(
				skipped.length > 0
					? t('explorer.importFailedReasons', { reasons: skippedReasons })
					: t('explorer.errImportEmpty')
			);
			return false;
		}
		notifyInfo(
			skipped.length > 0
				? t('explorer.importedPartialReasons', {
						count: imported.length,
						skipped: skipped.length,
						reasons: skippedReasons,
					})
				: t('explorer.imported', { count: imported.length })
		);
		// info 落点明细回传（外部拖入单个文件时按需自动打开）
		options?.onImported?.(imported);
		// info 覆盖替换的条目不得写入撤销（撤销会删除替换结果且原文件已不可恢复）；纯新增才记录
		const undoRels = imported.filter((item) => item.overwritten !== true).map((item) => item.rel);
		if (skipped.length === 0 && undoRels.length > 0) {
			undoRecorder.recordImport(undoRels);
		}
		await refreshGit();
		return true;
	};

	/** 仓内拖拽移动：复用剪切粘贴链路（重名增量命名、打开标签重映射、git 刷新语义完全一致） */
	const moveEntries = async (
		destDirRel: string,
		items: ExplorerClipboardItem[]
	): Promise<boolean> => {
		/** 粘贴明细结果（失败提示由调用方按结构化结果统一处理） */
		return (await pasteEntries(destDirRel, 'cut', items, {})).ok;
	};

	/**
	 * 逐项删除执行器：单条失败不影响同批其余项，成功项同步标签并刷新 git。
	 * @param rels 待删除相对路径
	 * @param channel 删除通道（回收站 / 永久删除）
	 */
	const runDeleteBatch = async (
		rels: string[],
		channel: 'fs:trashEntry' | 'fs:removeEntry'
	): Promise<ExplorerDeleteBatchResult> => {
		// info 只读门禁：任一目标命中只读规则时整批拒绝（失败项保留供降级重试判定）
		if (rels.some((rel) => isReadonlyRel(rel, false) || isReadonlyRel(rel, true))) {
			notifyError(t('explorer.errTargetReadonly'));
			return { ok: false, succeeded: [], failed: [...rels], errorCode: 'path-readonly' };
		}
		/** 成功项 */
		const succeeded: string[] = [];
		/** 失败项 */
		const failed: string[] = [];
		/** 首个失败原因 */
		let errorCode: string | undefined;
		for (const rel of rels) {
			const r = (await shell.invoke(channel, rel, rootOptions)) as {
				ok?: boolean;
				error?: string;
			};
			if (r?.ok) {
				succeeded.push(rel);
				continue;
			}
			failed.push(rel);
			errorCode = errorCode ?? r?.error ?? 'unknown';
		}
		if (succeeded.length > 0) {
			applyRemoval(succeeded);
			await refreshGit();
		}
		if (failed.length > 0) {
			notifyError(translateFsError(t, errorCode, 'explorer.errDelete', 'delete'));
		}
		return { ok: failed.length === 0, succeeded, failed, ...(errorCode ? { errorCode } : {}) };
	};

	/** 批量删除（移到回收站）：不写入撤销日志（回收站内容无法可靠还原） */
	const trashEntriesDetailed = (rels: string[]): Promise<ExplorerDeleteBatchResult> =>
		runDeleteBatch(rels, 'fs:trashEntry');

	/** 移到回收站的布尔兼容入口 */
	const trashEntries = async (rels: string[]): Promise<boolean> => (await trashEntriesDetailed(rels)).ok;

	/** 批量永久删除（不可恢复）：不写入撤销日志（无法可靠还原） */
	const deletePermanentDetailed = (rels: string[]): Promise<ExplorerDeleteBatchResult> =>
		runDeleteBatch(rels, 'fs:removeEntry');

	/** 永久删除的布尔兼容入口 */
	const deletePermanentEntries = async (rels: string[]): Promise<boolean> =>
		(await deletePermanentDetailed(rels)).ok;

	return {
		createEntry,
		importEntries,
		moveEntries,
		rename,
		pasteEntries,
		trashEntries,
		trashEntriesDetailed,
		deletePermanentEntries,
		deletePermanentDetailed,
		joinAbs,
		isReadonlyRel,
	};
}
