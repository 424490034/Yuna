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
import type { ExplorerClipboardItem } from '../components/sidebar/explorerTypes';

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

/** 资源管理器写操作集（新建/重命名/粘贴/删除 + 打开标签同步） */
export type ExplorerMutations = {
	createEntry: (parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 导入仓外（操作系统）条目到目标目录：复制语义，重名自动增量命名；部分成功也返回 true */
	importEntries: (destDirRel: string, absPaths: string[]) => Promise<boolean>;
	/** 仓内拖拽移动条目到目标目录：剪切粘贴语义（重名自动增量命名 + 打开标签路径同步） */
	moveEntries: (destDirRel: string, items: ExplorerClipboardItem[]) => Promise<boolean>;
	rename: (rel: string, isDir: boolean, nextName: string) => Promise<boolean>;
	pasteEntries: (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>
	) => Promise<boolean>;
	trashEntries: (rels: string[]) => Promise<boolean>;
	deletePermanentEntries: (rels: string[]) => Promise<boolean>;
	/** 相对路径 → 本根绝对路径 */
	joinAbs: (rel: string) => string;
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
		setOpenTabs,
		activeTabId,
		setActiveTabId,
		filePath,
		setFilePath,
		setEditorValue,
		setEditorInlineDiffByPath,
		refreshGit,
	} = params;
	const effectiveRootKey = rootKey && rootKey !== MAIN_ROOT_KEY ? rootKey : MAIN_ROOT_KEY;
	const isMain = effectiveRootKey === MAIN_ROOT_KEY;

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

	/** 创建条目（文件/文件夹；支持多级路径） */
	const createEntry = async (parentRel: string, name: string, kind: 'file' | 'dir'): Promise<boolean> => {
		const full = parentRel ? `${parentRel}/${name}` : name;
		const r = (await shell.invoke('fs:createEntry', full, kind, rootOptions)) as {
			ok?: boolean;
			error?: string;
		};
		if (!r?.ok) {
			notifyError(r?.error ?? t('explorer.errCreate'));
			return false;
		}
		await refreshGit();
		return true;
	};

	/** 重命名条目（同目录内） */
	const rename = async (rel: string, isDir: boolean, nextName: string): Promise<boolean> => {
		const next = nextName.trim();
		if (next === '') {
			return false;
		}
		const r = (await shell.invoke('fs:renameEntry', rel, next, rootOptions)) as {
			ok?: boolean;
			newRel?: string;
			error?: string;
		};
		if (!r?.ok) {
			notifyError(r?.error ?? t('explorer.errRename'));
			return false;
		}
		applyRemap([{ rel, newRel: r.newRel ?? rel, isDir }]);
		await refreshGit();
		return true;
	};

	/** 重名增量命名（与 VS Code simple 策略一致）：`a.ts` → `a - copy.ts`；目录 `src` → `src - copy` */
	const incrementalCopyName = (name: string, taken: Set<string>): string => {
		const dot = name.lastIndexOf('.');
		const base = dot > 0 ? name.slice(0, dot) : name;
		const ext = dot > 0 ? name.slice(dot) : '';
		let candidate = `${base} - copy${ext}`;
		let n = 2;
		while (taken.has(candidate)) {
			candidate = `${base} - copy ${n}${ext}`;
			n += 1;
		}
		return candidate;
	};

	/** 粘贴剪贴板条目（copy 复制 / cut 移动；重名时自动增量命名重试） */
	const pasteEntries = async (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>
	): Promise<boolean> => {
		// info 目标目录已有条目名集合（重名增量命名基准）
		const destList = (await shell.invoke('fs:listDir', destDirRel, rootOptions)) as {
			ok?: boolean;
			entries?: Array<{ name: string }>;
		};
		const taken = new Set((destList?.entries ?? []).map((e) => e.name));
		const movedPairs: Array<{ rel: string; newRel: string; isDir: boolean }> = [];
		for (const item of items) {
			const base = normPath(item.rel).split('/').pop() ?? item.rel;
			let nextName = nameOverrides[item.rel] ?? base;
			const channel = mode === 'copy' ? 'fs:copyEntry' : 'fs:moveEntry';
			let r = (await shell.invoke(channel, item.rel, destDirRel, nextName, rootOptions)) as {
				ok?: boolean;
				rel?: string;
				error?: string;
			};
			if (!r?.ok && r?.error === 'destination exists') {
				nextName = incrementalCopyName(nextName, taken);
				r = (await shell.invoke(channel, item.rel, destDirRel, nextName, rootOptions)) as {
					ok?: boolean;
					rel?: string;
					error?: string;
				};
			}
			if (!r?.ok) {
				notifyError(r?.error ?? t(mode === 'copy' ? 'explorer.errPaste' : 'explorer.errMove'));
				return false;
			}
			taken.add(nextName);
			if (mode === 'cut') {
				movedPairs.push({ rel: item.rel, newRel: r.rel ?? `${destDirRel}/${nextName}`, isDir: item.isDir });
			}
		}
		if (movedPairs.length > 0) {
			applyRemap(movedPairs);
		}
		await refreshGit();
		return true;
	};

	/**
	 * 导入仓外（操作系统拖入）条目到目标目录：一律复制，重名由主进程按增量命名避让。
	 * 逐项独立成败：全部失败按失败反馈，部分成功按计数反馈，不清空用户操作意图。
	 */
	const importEntries = async (destDirRel: string, absPaths: string[]): Promise<boolean> => {
		// info 空源不发起请求（主进程会以 invalid-import-payload 拒绝，属调用侧错误）
		if (absPaths.length === 0) {
			return false;
		}
		const r = (await shell.invoke('fs:importEntries', {
			absPaths,
			destDirRel,
			...(rootOptions ? rootOptions : {}),
		})) as {
			ok?: boolean;
			imported?: Array<{ name: string; rel: string }>;
			skipped?: Array<{ name: string; reason: string }>;
			error?: string;
		};
		if (!r?.ok) {
			// info 参考项目只读是最常见的可恢复失败，单独出文案；其余错误统一提示（与粘贴/移动链路一致）
			notifyError(r?.error === 'path-readonly' ? t('explorer.errReadonly') : t('explorer.errImport'));
			return false;
		}
		const imported = r.imported ?? [];
		const skipped = r.skipped ?? [];
		if (imported.length === 0) {
			notifyError(t('explorer.errImportEmpty'));
			return false;
		}
		notifyInfo(
			skipped.length > 0
				? t('explorer.importedPartial', { count: imported.length, skipped: skipped.length })
				: t('explorer.imported', { count: imported.length })
		);
		await refreshGit();
		return true;
	};

	/** 仓内拖拽移动：复用剪切粘贴链路（重名增量命名、打开标签重映射、git 刷新语义完全一致） */
	const moveEntries = async (
		destDirRel: string,
		items: ExplorerClipboardItem[]
	): Promise<boolean> => pasteEntries(destDirRel, 'cut', items, {});

	/** 批量删除（移到回收站） */
	const trashEntries = async (rels: string[]): Promise<boolean> => {
		for (const rel of rels) {
			const r = (await shell.invoke('fs:trashEntry', rel, rootOptions)) as {
				ok?: boolean;
				error?: string;
			};
			if (!r?.ok) {
				notifyError(r?.error ?? t('explorer.errDelete'));
				return false;
			}
		}
		applyRemoval(rels);
		await refreshGit();
		return true;
	};

	/** 批量永久删除（不可恢复） */
	const deletePermanentEntries = async (rels: string[]): Promise<boolean> => {
		for (const rel of rels) {
			const r = (await shell.invoke('fs:removeEntry', rel, rootOptions)) as {
				ok?: boolean;
				error?: string;
			};
			if (!r?.ok) {
				notifyError(r?.error ?? t('explorer.errDelete'));
				return false;
			}
		}
		applyRemoval(rels);
		await refreshGit();
		return true;
	};

	return {
		createEntry,
		importEntries,
		moveEntries,
		rename,
		pasteEntries,
		trashEntries,
		deletePermanentEntries,
		joinAbs,
	};
}
