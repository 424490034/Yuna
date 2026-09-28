/**
 * useEditorGroupsCore：编辑器分组服务（状态 owner）。
 * 持有分组列表（每组 tabIds/activeTabId/mru）+ 活动组 id；tab 对象池由外部
 * （useEditorTabs 的 openTabs）持有，本服务仅按 id 引用池记录。
 * 分组生命周期遵循 delta spec（specs/ide-editor-groups/spec.md：拆分/关闭/组数下限/焦点回退）。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { GroupDirection } from '../components/editor/grid/gridModel';
import { moveView as gridMoveView, removeView as gridRemoveView } from '../components/editor/grid/gridModel';
import { applyEditorLayout, collectLeafIds, type EditorPartLayout } from '../components/editor/grid/applyLayout';
import type { UseGridLayoutApi } from '../components/editor/grid/useGridLayout';
import { clearEditorViewStatesForGroup } from '../utils/monacoModelRegistry';
import type { EditorTab } from '../components/editor/EditorTabBar';

/** 初始组 id（与 grid 初始叶 id 一致） */
export const INITIAL_GROUP_ID = 'g1';

/** 分组模型：组内 tab 引用序列 + 活动编辑器 + 最近使用栈 + 预览/固定标记 */
export interface EditorGroupModel {
	id: string;
	tabIds: string[];
	activeTabId: string | null;
	mru: string[];
	/** 组内预览态 tab id（null=无预览；enablePreview 开启时新开替换预览） */
	previewTabId?: string | null;
	/** 组内 pinned tab id 集合（排序置顶、不被预览替换、批量关闭保留） */
	pinnedTabIds?: string[];
	/** 组锁定：锁定组不接收新打开的编辑器（打开路由回落第一个未锁定组，全锁定时新建组） */
	locked?: boolean;
}

/** 组操作选项 */
export interface AddGroupOpts {
	/** 复制锚点组活动 tab 到新组（拆分编辑器语义） */
	copy?: boolean;
	/** 新组尺寸策略：true=全部组均分（splitSizing=distribute）；false=活动组对半 */
	distribute?: boolean;
}

/** 组内打开编辑器选项（P2 预览态） */
export interface OpenEditorOpts {
	/** 以预览态打开（enablePreview 语义：下一个预览打开会替换本 tab） */
	preview?: boolean;
}

/**
 * 预览替换判定（纯函数，hook 与 glue 共用防条件漂移）：
 * 预览态打开且组内存在旧预览（非 pinned、非目标自身）时返回被替换的旧预览 tab id，否则 null。
 * 目标 tab 已在组内时不发生替换（激活语义，旧预览保留为常规 tab）。
 */
export function computeReplacedPreview(g: EditorGroupModel, tabId: string, preview: boolean): string | null {
	if (!preview) return null;
	const oldPreview = g.previewTabId ?? null;
	if (oldPreview == null || oldPreview === tabId) return null;
	if (!g.tabIds.includes(oldPreview)) return null;
	if ((g.pinnedTabIds ?? []).includes(oldPreview)) return null;
	if (g.tabIds.includes(tabId)) return null;
	return oldPreview;
}

/**
 * 求打开编辑器的目标组 id（锁定组回落，纯函数供 glue 与测试共用）：
 * 活动组未锁定 → 活动组；活动组锁定 → 按 leafOrder 取第一个未锁定组；
 * 全部锁定 → null（由调用方新建未锁定组承载）。
 */
export function resolveOpenTargetGroupId(
	groups: EditorGroupModel[],
	activeGroupId: string,
	leafOrder: string[]
): string | null {
	const active = groups.find((g) => g.id === activeGroupId);
	if (!active) {
		return null;
	}
	if (!active.locked) {
		return active.id;
	}
	for (const id of leafOrder) {
		const g = groups.find((x) => x.id === id);
		if (g && !g.locked) {
			return g.id;
		}
	}
	return null;
}

/** 服务构造参数 */
interface UseEditorGroupsCoreParams {
	/** tab 对象池（仅用于类型引用，服务内部按 id 操作） */
	openTabs: EditorTab[];
	/** grid 布局 API（组结构由 grid 持有，服务同步组状态） */
	grid: UseGridLayoutApi;
	/** 关闭组内最后一个编辑器后自动移除该组（workbench.editor.closeEmptyGroups，默认 true） */
	closeEmptyGroups?: boolean;
}

/** 编辑器分组服务：分组增删移/活动组/组内编辑器管理 */
export function useEditorGroupsCore({ openTabs, grid, closeEmptyGroups = true }: UseEditorGroupsCoreParams) {
	// grid API 每渲染同步到 ref（调用方传入的可能是旧渲染快照，root 等读操作必须取最新）
	const gridRef = useRef(grid);
	gridRef.current = grid;
	// 分组状态：初始单组（与 grid 初始叶同名）
	const [groups, setGroups] = useState<EditorGroupModel[]>(() => [
		{ id: INITIAL_GROUP_ID, tabIds: [], activeTabId: null, mru: [] },
	]);
	const [activeGroupId, setActiveGroupId] = useState<string>(INITIAL_GROUP_ID);
	// 焦点组 id 最新值（ref：setGroups 函数式更新内读取，规避闭包滞后）
	const groupIdRef = useRef<string>(INITIAL_GROUP_ID);
	groupIdRef.current = activeGroupId;
	// 新组 id 自增计数
	const [nextGroupSeq, setNextGroupSeq] = useState(2);
	// 组级 MRU（组激活顺序栈，首=最近激活；删除活动组时回退目标用它求，语义同 VS Code MOST_RECENTLY_ACTIVE[1]）
	const groupMruRef = useRef<string[]>([INITIAL_GROUP_ID]);

	/** 组激活登记到 MRU 栈顶（去重） */
	const touchGroupMru = useCallback((groupId: string) => {
		groupMruRef.current = [groupId, ...groupMruRef.current.filter((id) => id !== groupId)];
	}, []);

	/** 求删除组后的接管组 id：MRU 栈中除被删组外的第一项（缺失回退组数组首项） */
	const takeoverGroupOf = useCallback(
		(excludeGroupId: string, fallback: EditorGroupModel[]): string | null =>
			groupMruRef.current.find((id) => id !== excludeGroupId && fallback.some((g) => g.id === id)) ??
			fallback.find((g) => g.id !== excludeGroupId)?.id ??
			null,
		[]
	);

	/** 按 id 取组模型 */
	const getGroup = useCallback(
		(groupId: string): EditorGroupModel | undefined => groups.find((g) => g.id === groupId),
		[groups]
	);

	/** 活动组的活动 tab id（桥接旧全局 activeTabId 语义） */
	const bridgeActiveTabId = useMemo(() => {
		const active = groups.find((g) => g.id === activeGroupId);
		return active?.activeTabId ?? null;
	}, [groups, activeGroupId]);

	/** 激活组（仅切焦点，不加载内容——内容加载由上层 glue 注入；登记组级 MRU） */
	const activateGroup = useCallback(
		(groupId: string) => {
			// info 立即同步焦点 ref：同一事件批内后续写入（setActiveTabId 等）依赖最新焦点组，
			// info 等渲染期同步会滞后一个状态周期，批内调用全落旧组
			groupIdRef.current = groupId;
			touchGroupMru(groupId);
			setActiveGroupId(groupId);
		},
		[touchGroupMru]
	);

	/**
	 * 写活动组的 activeTabId 并置顶 mru（tab 必须属于活动组才写入）。
	 * info 写入恒为组作用域（activeEditor 是组内状态）：同一 tab 可被多组持有（拆分复制），
	 * info 禁止按 tabId 反查归属组——反查恒命中组数组靠前的组，切焦点时会把其他组的活动 tab 拉走。
	 */
	const setActiveTabId = useCallback((tabId: string | null) => {
		setGroups((prev) => {
			// info 焦点组 id 经 ref 取最新（组激活后同一事件批内立即调用时渲染尚未落地）
			const focus = groupIdRef.current;
			const focusGroup = prev.find((g) => g.id === focus);
			if (!focusGroup || (tabId != null && !focusGroup.tabIds.includes(tabId))) {
				return prev;
			}
			return prev.map((g) => {
				if (g.id !== focus) return g;
				if (tabId == null) {
					return { ...g, activeTabId: null };
				}
				const mru = [tabId, ...g.mru.filter((t) => t !== tabId)];
				return { ...g, activeTabId: tabId, mru };
			});
		});
	}, []);

	/** 在锚点组旁按方向新建分组；返回新组 id；活动组切到新组 */
	const addGroup = useCallback(
		(anchorGroupId: string, direction: GroupDirection, opts?: AddGroupOpts): string => {
			const newId = `g${nextGroupSeq}`;
			setNextGroupSeq((n) => n + 1);
			setGroups((prev) => {
				const anchor = prev.find((g) => g.id === anchorGroupId);
				const copied = opts?.copy === true && anchor?.activeTabId != null;
				const newGroup: EditorGroupModel = {
					id: newId,
					tabIds: copied ? [anchor!.activeTabId as string] : [],
					activeTabId: copied ? anchor!.activeTabId : null,
					mru: copied ? [anchor!.activeTabId as string] : [],
				};
				return [...prev, newGroup];
			});
			grid.addView(anchorGroupId, direction, newId, opts?.distribute ? 'distribute' : 'auto');
			touchGroupMru(newId);
			setActiveGroupId(newId);
			return newId;
		},
		[grid, nextGroupSeq, touchGroupMru]
	);

	/** 移除分组；组数下限 1（最后一组清空保留壳）。
	 *  非空组先并入 MRU 次组（编辑器不丢）再删组；活动组被删时焦点回退 MRU 次序组。 */
	const removeGroup = useCallback(
		(groupId: string) => {
			const source = groups.find((g) => g.id === groupId);
			// 接管组：MRU 栈中除被删组外的第一项（VS Code getGroups(MOST_RECENTLY_ACTIVE)[1] 语义）
			const takeoverId = takeoverGroupOf(groupId, groups);
			if (groups.length > 1) {
				// 非空组：成员并入接管组（幂等去重），不丢编辑器
				if (source && source.tabIds.length > 0 && takeoverId) {
					setGroups((prev) => {
						const src = prev.find((g) => g.id === groupId);
						return prev
							.filter((g) => g.id !== groupId)
							.map((g) => {
								if (g.id !== takeoverId || !src) return g;
								const merged = [...g.tabIds];
								for (const tid of src.tabIds) {
									if (!merged.includes(tid)) merged.push(tid);
								}
								return { ...g, tabIds: merged };
							});
					});
				} else {
					setGroups((prev) => prev.filter((g) => g.id !== groupId));
				}
				grid.removeView(groupId);
				// info 裁撤组的视图态缓存同步清理（防会话期死数据累积）
				clearEditorViewStatesForGroup(groupId);
			} else {
				// 最后一组：清空成员保留壳（编辑器区不得进入 0 组态）
				setGroups((prev) =>
					prev.map((g) => (g.id === groupId ? { ...g, tabIds: [], activeTabId: null, mru: [] } : g))
				);
			}
			// 活动组被删：焦点回退接管组
			if (groups.length > 1 && activeGroupId === groupId && takeoverId) {
				// info 立即同步焦点 ref（同 activateGroup：批内后续写入依赖最新焦点组）
				groupIdRef.current = takeoverId;
				touchGroupMru(takeoverId);
				setActiveGroupId(takeoverId);
			}
		},
		[grid, groups, activeGroupId, takeoverGroupOf, touchGroupMru]
	);

	/** 预览替换判定：目标 tab 为 pinned 时不替换（保护语义）；否则替换旧预览 */
	const openEditorInGroup = useCallback((groupId: string, tabId: string, opts?: OpenEditorOpts) => {
		setGroups((prev) =>
			prev.map((g) => {
				if (g.id !== groupId) return g;
				const exists = g.tabIds.includes(tabId);
				const replaced = computeReplacedPreview(g, tabId, opts?.preview === true);
				const tabIds = exists
					? g.tabIds
					: replaced
						? [...g.tabIds.filter((t) => t !== replaced), tabId]
						: [...g.tabIds, tabId];
				// 被替换预览同步移出 mru：残留会让后续关闭回退 activeTabId 时命中悬空 id（幽灵编辑器根因）
				const mruBase = replaced ? g.mru.filter((t) => t !== replaced) : g.mru;
				const mru = [tabId, ...mruBase.filter((t) => t !== tabId)];
				return {
					...g,
					tabIds,
					activeTabId: tabId,
					mru,
					previewTabId: opts?.preview === true ? tabId : g.previewTabId === tabId ? null : g.previewTabId,
				};
			})
		);
	}, []);

	/** 预览转正（Keep Open：tab 不再被后续预览替换） */
	const keepEditor = useCallback((groupId: string, tabId: string) => {
		setGroups((prev) =>
			prev.map((g) => {
				if (g.id !== groupId || g.previewTabId !== tabId) return g;
				return { ...g, previewTabId: null };
			})
		);
	}, []);

	/** 固定 tab：置顶排序并登记 pinned（不被预览替换、批量关闭保留） */
	const pinTab = useCallback((groupId: string, tabId: string) => {
		setGroups((prev) =>
			prev.map((g) => {
				if (g.id !== groupId || !g.tabIds.includes(tabId)) return g;
				const rest = g.tabIds.filter((t) => t !== tabId);
				const pinned = (g.pinnedTabIds ?? []).filter((t) => t !== tabId);
				return {
					...g,
					tabIds: [tabId, ...rest],
					pinnedTabIds: [tabId, ...pinned],
					previewTabId: g.previewTabId === tabId ? null : g.previewTabId,
				};
			})
		);
	}, []);

	/** 取消固定（从 pinned 集合移除，恢复常规排序参与） */
	const unpinTab = useCallback((groupId: string, tabId: string) => {
		setGroups((prev) =>
			prev.map((g) => {
				if (g.id !== groupId) return g;
				return { ...g, pinnedTabIds: (g.pinnedTabIds ?? []).filter((t) => t !== tabId) };
			})
		);
	}, []);

	/** 组锁定开关（锁定组不接收新打开的编辑器；勾选态经组模型 locked 呈现） */
	const toggleGroupLock = useCallback((groupId: string) => {
		setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, locked: !g.locked } : g)));
	}, []);

	/** 组内移除编辑器：activeTabId/mru 回退到 mru 下一个（不动 tab 池）；组空时按 closeEmptyGroups 自动移除（grid 叶同步删） */
	const removeEditorFromGroup = useCallback(
		(groupId: string, tabId: string) => {
			const target = groups.find((g) => g.id === groupId);
			if (!target || !target.tabIds.includes(tabId)) return;
			const tabIds = target.tabIds.filter((t) => t !== tabId);
			// 自动移除空组：非最后一组且 closeEmptyGroups 开启（grid 叶与组状态同步删除）
			const willDropGroup = closeEmptyGroups && tabIds.length === 0 && groups.length > 1;
			if (willDropGroup) {
				gridRef.current.removeView(groupId);
			}
			setGroups((prev) => {
				const next = prev.map((g) => {
					if (g.id !== groupId) return g;
					const mru = g.mru.filter((t) => t !== tabId);
					// 活动回退限定组内剩余成员：mru 悬空残留不得成为 activeTabId（幽灵编辑器防御）
					const activeTabId =
						g.activeTabId === tabId ? (mru.find((t) => tabIds.includes(t)) ?? null) : g.activeTabId;
					return { ...g, tabIds, mru, activeTabId };
				});
				return willDropGroup ? next.filter((g) => g.id !== groupId) : next;
			});
			// info 空组销毁且被删组是活动组：焦点回退 MRU 次组（removeGroup 同语义）。
			// info 缺失回退会让 activeGroupId 悬空指向已销毁组，后续打开/激活全部静默落空
			if (willDropGroup && activeGroupId === groupId) {
				const takeoverId = takeoverGroupOf(groupId, groups);
				if (takeoverId) {
					groupIdRef.current = takeoverId;
					touchGroupMru(takeoverId);
					setActiveGroupId(takeoverId);
				}
			}
		},
		[groups, closeEmptyGroups, activeGroupId, takeoverGroupOf, touchGroupMru]
	);

	/** 移动编辑器到目标组（groupId 指定或按 direction 新建）；焦点跟随目标组，源组移空自动回收（VS Code moveEditor 语义） */
	const moveEditorToGroup = useCallback(
		(tabId: string, opts?: { groupId?: string; direction?: GroupDirection }) => {
			const sourceGroup = groups.find((g) => g.tabIds.includes(tabId));
			if (!sourceGroup) return;
			let targetId = opts?.groupId;
			if (!targetId && opts?.direction) {
				targetId = addGroup(sourceGroup.id, opts.direction, {});
			}
			if (!targetId || targetId === sourceGroup.id) return;
			// info VS Code：moveCopyEditorsToGroup 末尾 targetGroup.focus()——焦点跟随目标组
			touchGroupMru(targetId);
			setActiveGroupId(targetId);
			// info 源组将移空（唯一 tab 被移走）且允许关空组：删除源组（网格份额同步回收）
			// info 目标组此时必已存在（groupId 已有 / direction 已新建），回收源组不会进入 0 组态
			const willDropSource = closeEmptyGroups && sourceGroup.tabIds.length === 1;
			if (willDropSource) {
				gridRef.current.removeView(sourceGroup.id);
				clearEditorViewStatesForGroup(sourceGroup.id);
			}
			setGroups((prev) => {
				const next = prev.map((g) => {
					if (g.id === sourceGroup.id) {
						const tabIds = g.tabIds.filter((t) => t !== tabId);
						const mru = g.mru.filter((t) => t !== tabId);
						const activeTabId = g.activeTabId === tabId ? (mru[0] ?? null) : g.activeTabId;
						return { ...g, tabIds, mru, activeTabId };
					}
					if (g.id === targetId) {
						if (g.tabIds.includes(tabId)) return g;
						const mru = [tabId, ...g.mru];
						return { ...g, tabIds: [...g.tabIds, tabId], activeTabId: tabId, mru };
					}
					return g;
				});
				return willDropSource ? next.filter((g) => g.id !== sourceGroup.id) : next;
			});
		},
		[groups, addGroup, closeEmptyGroups, touchGroupMru]
	);

	/** 复制编辑器到目标组（源组保留引用） */
	const copyEditorToGroup = useCallback((tabId: string, groupId: string) => {
		setGroups((prev) =>
			prev.map((g) => {
				if (g.id !== groupId || g.tabIds.includes(tabId)) return g;
				return { ...g, tabIds: [...g.tabIds, tabId], activeTabId: tabId, mru: [tabId, ...g.mru] };
			})
		);
	}, []);

	/** 激活某组某编辑器（含组焦点切换，登记组级 MRU） */
	const setActiveEditor = useCallback(
		(groupId: string, tabId: string) => {
			// info 立即同步焦点 ref（同 activateGroup：批内后续写入依赖最新焦点组）
			groupIdRef.current = groupId;
			touchGroupMru(groupId);
			setActiveGroupId(groupId);
			setGroups((prev) =>
				prev.map((g) => {
					if (g.id !== groupId || !g.tabIds.includes(tabId)) return g;
					return { ...g, activeTabId: tabId, mru: [tabId, ...g.mru.filter((t) => t !== tabId)] };
				})
			);
		},
		[touchGroupMru]
	);

	/** 组内 tab 重排（活动标签不变） */
	const reorderTabInGroup = useCallback((groupId: string, tabId: string, toIndex: number) => {
		setGroups((prev) =>
			prev.map((g) => {
				if (g.id !== groupId) return g;
				const from = g.tabIds.indexOf(tabId);
				if (from < 0) return g;
				const tabIds = [...g.tabIds];
				tabIds.splice(from, 1);
				tabIds.splice(Math.max(0, Math.min(toIndex, tabIds.length)), 0, tabId);
				return { ...g, tabIds };
			})
		);
	}, []);

	/** 应用预设布局：重建网格并把组状态同步到新叶（多余组合并进最后叶，不足补空组） */
	const applyGridLayout = useCallback(
		(layout: EditorPartLayout) => {
			// 现有组 id（前序，迁入顺序）
			const existingIds = groups.map((g) => g.id);
			const rebuilt = applyEditorLayout(grid.root, layout);
			const newLeafIds: string[] = [];
			collectLeafIds(rebuilt, newLeafIds);
			grid.replaceRoot(rebuilt);
			setGroups((prev) => {
				// 按新叶顺序映射组状态；多余组的成员并入最后一个叶组
				const byId = new Map(prev.map((g) => [g.id, g]));
				const nextGroups: EditorGroupModel[] = [];
				for (const leafId of newLeafIds) {
					const existing = byId.get(leafId);
					if (existing) {
						nextGroups.push(existing);
					} else {
						// 新叶：优先吸收被裁撤组的成员，否则空组
						nextGroups.push({
							id: leafId,
							tabIds: [],
							activeTabId: null,
							mru: [],
						});
					}
				}
				// 被裁撤组的成员并入最后叶组
				const removed = prev.filter((g) => !newLeafIds.includes(g.id));
				const lastGroup = nextGroups[nextGroups.length - 1];
				if (lastGroup && removed.length > 0) {
					for (const g of removed) {
						for (const tid of g.tabIds) {
							if (!lastGroup.tabIds.includes(tid)) {
								lastGroup.tabIds.push(tid);
							}
						}
					}
				}
				// 活动组回退：不在新叶集合则取第一项
				if (!newLeafIds.includes(activeGroupId)) {
					setActiveGroupId(nextGroups[0]?.id ?? INITIAL_GROUP_ID);
				}
				return nextGroups;
			});
			void existingIds;
		},
		[groups, grid, activeGroupId]
	);

	/** 恢复持久化组状态（布局恢复路径：整体替换组列表与活动组）。
	 *  info 新组 id 序号下限同步为「恢复组 id 数字最大值+1」，防刷新恢复后拆分新建组 id 与既有叶冲突（叶重复导致 grid 错位） */
	const restoreGroups = useCallback(
		(
			restored: Array<{ id: string; tabIds: string[]; activeTabId: string | null; mru: string[] }>,
			activeId: string
		) => {
			setGroups(restored.map((g) => ({ id: g.id, tabIds: [...g.tabIds], activeTabId: g.activeTabId, mru: [...g.mru] })));
			// info 活动组防御：持久化快照可能携带已销毁组 id（历史悬空残留），不在恢复列表则回退首组
			const effectiveActiveId = restored.some((g) => g.id === activeId) ? activeId : restored[0]?.id ?? INITIAL_GROUP_ID;
			setActiveGroupId(effectiveActiveId);
			touchGroupMru(effectiveActiveId);
			const maxSeq = restored.reduce((acc, g) => {
				const m = /^g(\d+)$/.exec(g.id);
				return m ? Math.max(acc, Number(m[1])) : acc;
			}, 1);
			setNextGroupSeq((n) => Math.max(n, maxSeq + 1));
		},
		[touchGroupMru]
	);

	/** 批量关闭统一收口：按 keep 集合裁剪组内 tab；keep 为空且非最后一组时自动销毁该组（closeEmptyGroups 语义，grid 叶同步删） */
	const applyBatchCloseInGroup = useCallback(
		(
			groupId: string,
			computeKeep: (g: EditorGroupModel) => { keep: string[]; activeTabId: string | null }
		) => {
			const target = groups.find((g) => g.id === groupId);
			if (!target) return;
			const { keep, activeTabId } = computeKeep(target);
			const willDropGroup = closeEmptyGroups && keep.length === 0 && groups.length > 1;
			if (willDropGroup) {
				gridRef.current.removeView(groupId);
				clearEditorViewStatesForGroup(groupId);
			}
			setGroups((prev) => {
				const next = prev.map((g) => {
					if (g.id !== groupId) return g;
					return {
						...g,
						tabIds: keep,
						activeTabId: willDropGroup ? null : activeTabId,
						mru: g.mru.filter((t) => keep.includes(t)),
						previewTabId: keep.includes(g.previewTabId ?? '') ? g.previewTabId : null,
					};
				});
				return willDropGroup ? next.filter((g) => g.id !== groupId) : next;
			});
			// info 空组销毁且被删组是活动组：焦点回退 MRU 次组（removeGroup 同语义，防活动组悬空）
			if (willDropGroup && activeGroupId === groupId) {
				const takeoverId = takeoverGroupOf(groupId, groups);
				if (takeoverId) {
					groupIdRef.current = takeoverId;
					touchGroupMru(takeoverId);
					setActiveGroupId(takeoverId);
				}
			}
		},
		[groups, closeEmptyGroups, activeGroupId, takeoverGroupOf, touchGroupMru]
	);

	/** 批量关闭：保留目标与 pinned tab，关闭组内其他（右键菜单 Close Others） */
	const closeOtherEditorsInGroup = useCallback(
		(groupId: string, keepTabId: string) => {
			applyBatchCloseInGroup(groupId, (g) => {
				const pinned = g.pinnedTabIds ?? [];
				const keep = g.tabIds.filter((t) => t === keepTabId || pinned.includes(t));
				return { keep, activeTabId: g.tabIds.includes(keepTabId) ? keepTabId : null };
			});
		},
		[applyBatchCloseInGroup]
	);

	/** 批量关闭：关闭目标右侧全部 tab（pinned 保留，右键菜单 Close to the Right） */
	const closeEditorsToTheRightInGroup = useCallback(
		(groupId: string, anchorTabId: string) => {
			applyBatchCloseInGroup(groupId, (g) => {
				const anchorIdx = g.tabIds.indexOf(anchorTabId);
				if (anchorIdx < 0) return { keep: g.tabIds, activeTabId: g.activeTabId ?? null };
				const pinned = g.pinnedTabIds ?? [];
				const keep = g.tabIds.filter((t, i) => i <= anchorIdx || pinned.includes(t));
				// 活动标签被关闭时回退锚点
				const activeTabId =
					g.activeTabId != null && keep.includes(g.activeTabId) ? g.activeTabId : anchorTabId;
				return { keep, activeTabId };
			});
		},
		[applyBatchCloseInGroup]
	);

	/** 批量关闭：组内清空 pinned 之外全部（keep 空时自动销毁组，右键菜单 Close All） */
	const closeAllEditorsInGroup = useCallback(
		(groupId: string) => {
			applyBatchCloseInGroup(groupId, (g) => {
				const pinned = g.pinnedTabIds ?? [];
				const keep = g.tabIds.filter((t) => pinned.includes(t));
				return { keep, activeTabId: keep.includes(g.activeTabId ?? '') ? g.activeTabId : (keep[0] ?? null) };
			});
		},
		[applyBatchCloseInGroup]
	);

	/** 批量关闭：关闭干净 tab（脏与 pinned 保留；keep 空时自动销毁组，右键菜单 Close Saved） */
	const closeSavedEditorsInGroup = useCallback(
		(groupId: string, isDirty: (tabId: string) => boolean) => {
			applyBatchCloseInGroup(groupId, (g) => {
				const pinned = g.pinnedTabIds ?? [];
				const keep = g.tabIds.filter((t) => isDirty(t) || pinned.includes(t));
				return { keep, activeTabId: keep.includes(g.activeTabId ?? '') ? g.activeTabId : (keep[0] ?? null) };
			});
		},
		[applyBatchCloseInGroup]
	);

	/** 组移动：以目标方向邻居为锚换位（workbench.action.moveActiveEditorGroup*；无邻居时 no-op） */
	const moveGroup = useCallback(
		(groupId: string, direction: GroupDirection) => {
			// 读最新 grid API（ref 同步），本地计算 moveView 纯函数结果
			const g = gridRef.current;
			const leavesBefore: string[] = [];
			collectLeafIds(g.root, leavesBefore);
			const idx = leavesBefore.indexOf(groupId);
			if (idx < 0) return;
			const neighborId =
				direction === 'left' || direction === 'up' ? leavesBefore[idx - 1] : leavesBefore[idx + 1];
			if (neighborId == null) return;
			const nextRoot = gridMoveView(g.root, groupId, neighborId, direction);
			if (!nextRoot) return;
			g.replaceRoot(nextRoot);
			// 组数组按新叶序重排
			const order: string[] = [];
			collectLeafIds(nextRoot, order);
			setGroups((prev) => {
				const byId = new Map(prev.map((x) => [x.id, x]));
				const next = order.map((id) => byId.get(id)).filter((x): x is EditorGroupModel => x != null);
				return next.length === prev.length ? next : prev;
			});
		},
		[]
	);

	/** 组复制：grid addView + 深拷贝组成员到新组（workbench.action.duplicateActiveEditorGroup*） */
	const copyGroup = useCallback(
		(groupId: string, direction: GroupDirection): string => {
			const newId = `g${nextGroupSeq}`;
			setNextGroupSeq((n) => n + 1);
			setGroups((prev) => {
				const src = prev.find((g) => g.id === groupId);
				return [
					...prev,
					{
						id: newId,
						tabIds: [...(src?.tabIds ?? [])],
						activeTabId: src?.activeTabId ?? null,
						mru: [...(src?.mru ?? [])],
						previewTabId: src?.previewTabId ?? null,
						pinnedTabIds: [...(src?.pinnedTabIds ?? [])],
					},
				];
			});
			grid.addView(groupId, direction, newId);
			touchGroupMru(newId);
			setActiveGroupId(newId);
			return newId;
		},
		[grid, nextGroupSeq, touchGroupMru]
	);

	/** 组合并：源组成员并入目标组（幂等去重）并移除源组（workbench.action.joinTwoGroups） */
	const mergeGroup = useCallback(
		(sourceId: string, targetId: string) => {
			if (sourceId === targetId) return;
			grid.removeView(sourceId);
			setGroups((prev) => {
				const src = prev.find((g) => g.id === sourceId);
				const next = prev
					.filter((g) => g.id !== sourceId)
					.map((g) => {
						if (g.id !== targetId || !src) return g;
						const merged = [...g.tabIds];
						for (const tid of src.tabIds) {
							if (!merged.includes(tid)) merged.push(tid);
						}
						return { ...g, tabIds: merged };
					});
				if (activeGroupId === sourceId) {
					setActiveGroupId(targetId);
				}
				return next;
			});
		},
		[grid, activeGroupId]
	);

	/** 合并所有组到活动组（workbench.action.joinAllGroups；一次性函数式聚合，规避连续 setState 的 stale 读） */
	const joinAllGroups = useCallback(() => {
		const targetId = activeGroupId;
		setGroups((prev) => {
			const target = prev.find((x) => x.id === targetId);
			if (!target) return prev;
			const others = prev.filter((x) => x.id !== targetId);
			if (others.length === 0) return prev;
			const merged = [...target.tabIds];
			for (const o of others) {
				for (const tid of o.tabIds) {
					if (!merged.includes(tid)) merged.push(tid);
				}
			}
			return [{ ...target, tabIds: merged }];
		});
		// grid 层：除活动组叶外全部移除（保留目标叶）
		const g = gridRef.current;
		const leaves: string[] = [];
		collectLeafIds(g.root, leaves);
		let root = g.root;
		for (const leafId of leaves) {
			if (leafId !== targetId) {
				root = gridRemoveView(root, leafId) ?? root;
			}
		}
		g.replaceRoot(root);
	}, [activeGroupId]);

	// openTabs 仅用于类型引用（池清理判定由上层 glue 执行）
	void openTabs;

	return {
		groups,
		activeGroupId,
		groupCount: groups.length,
		bridgeActiveTabId,
		getGroup,
		activateGroup,
		setActiveTabId,
		openEditorInGroup,
		keepEditor,
		pinTab,
		unpinTab,
		toggleGroupLock,
		addGroup,
		removeGroup,
		removeEditorFromGroup,
		moveEditorToGroup,
		copyEditorToGroup,
		setActiveEditor,
		reorderTabInGroup,
		applyGridLayout,
		restoreGroups,
		closeOtherEditorsInGroup,
		closeEditorsToTheRightInGroup,
		closeAllEditorsInGroup,
		closeSavedEditorsInGroup,
		moveGroup,
		copyGroup,
		mergeGroup,
		joinAllGroups,
	};
}

export type EditorGroupsCoreApi = ReturnType<typeof useEditorGroupsCore>;
