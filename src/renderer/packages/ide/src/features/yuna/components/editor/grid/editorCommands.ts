/**
 * editorCommands：编辑器分组命令注册与键位绑定。
 * 命令 id 与行为以 delta spec（specs/ide-editor-commands/spec.md）为准；P0 覆盖拆分/关组/组聚焦子集。
 */

import { useEffect } from 'react';
import type { GroupDirection } from '../../../../../../../agent-chat/src/components/editor/grid/gridModel';
import { getNeighborViews } from '../../../../../../../agent-chat/src/components/editor/grid/gridModel';
import type { EditorPartLayout } from '../../../../../../../agent-chat/src/components/editor/grid/applyLayout';
import type { UseGridLayoutApi } from '../../../../../../../agent-chat/src/components/editor/grid/useGridLayout';
import type { EditorGroupsCoreApi } from '../../../../../../../agent-chat/src/hooks/useEditorGroups';
import { canonicalKeyId } from '../../../utils/keybindingConflictCore';

/** 命令 API 依赖（由装配层注入） */
export interface EditorCommandsApi {
	/** grid 布局 API */
	grid: UseGridLayoutApi;
	/** 分组服务 API */
	groupsApi: EditorGroupsCoreApi;
	/** 默认拆分方向（workbench.editor.openSideBySideDirection，默认 right） */
	openSideBySideDirection: 'right' | 'down';
	/** 拆分尺寸策略（auto/distribute/split，默认 auto） */
	splitSizing?: 'auto' | 'distribute' | 'split';
	/** 标签导航回调（由 glue 落组内激活 + 内容加载；direction=±1 / index=绝对位 / move=组内移动） */
	onTabNavigate?: (opts: { direction?: 1 | -1; index?: number; move?: 1 | -1 }) => void;
	/** 关闭活动编辑器（走脏确认链路） */
	onCloseActiveEditor?: () => void;
	/** 重新打开最近关闭的编辑器（由 glue 走打开链路） */
	onReopenClosedEditor?: () => void;
	/** diff 导航（活动组上一处/下一处更改；经 diffEditorRegistry 路由） */
	onDiffNavigate?: (target: 'next' | 'previous') => void;
	/** 可访问差异查看器（活动组 diff 实例；next=true 打开/下一步） */
	onAccessibleDiffViewer?: (next: boolean) => void;
	/** 关闭活动组未修改编辑器（Ctrl+K U，走关闭链路保留池同步） */
	onCloseUnmodifiedEditors?: () => void;
	/** 关闭活动组全部编辑器（Ctrl+K W，走脏确认链路保留池同步） */
	onCloseAllEditorsInActiveGroup?: () => void;
	/** 跨组关闭全部编辑器（Ctrl+K Ctrl+W；由 glue 走关闭链 + 组裁撤，命令层不直接改组状态） */
	onCloseAllGroupsEditors?: () => void;
	/** 最近使用标签切换（Ctrl+Tab 正向 / Ctrl+Shift+Tab 反向；由 glue 走 MRU 游标） */
	onOpenRecentTab?: (direction: 1 | -1) => void;
	/** 导航历史回退/前进（Alt+← / Alt+→；由 glue 消费导航栈并跳转） */
	onNavHistory?: (direction: 'back' | 'forward') => void;
}

/** 求默认方向的正交方向 */
function orthogonalOf(d: 'right' | 'down'): GroupDirection {
	return d === 'right' ? 'down' : 'right';
}

/** 命令表：命令 id → 执行函数 */
export function createEditorCommands(api: EditorCommandsApi): Record<string, () => void> {
	/** 按方向拆分（复制活动编辑器到新组，尺寸策略随设置） */
	const split = (direction: GroupDirection): void => {
		const sizing = api.splitSizing === 'distribute' ? 'distribute' : 'auto';
		void api.groupsApi.addGroup(api.groupsApi.activeGroupId, direction, {
			copy: true,
			...(sizing === 'distribute' ? {} : {}),
		});
	};

	return {
		// 默认方向拆分（复制活动编辑器）
		'workbench.action.splitEditor': () => split(api.openSideBySideDirection),
		// 正交拆分
		'workbench.action.splitEditorOrthogonal': () => split(orthogonalOf(api.openSideBySideDirection)),
		// 指定方向拆分
		'workbench.action.splitEditorLeft': () => split('left'),
		'workbench.action.splitEditorRight': () => split('right'),
		'workbench.action.splitEditorUp': () => split('up'),
		'workbench.action.splitEditorDown': () => split('down'),
		// 关闭活动组
		'workbench.action.closeGroup': () => {
			api.groupsApi.removeGroup(api.groupsApi.activeGroupId);
		},
		// 组聚焦（1..8，按叶前序）
		'workbench.action.focusFirstEditorGroup': () => focusGroupN(api, 1),
		'workbench.action.focusSecondEditorGroup': () => focusGroupN(api, 2),
		'workbench.action.focusThirdEditorGroup': () => focusGroupN(api, 3),
		'workbench.action.focusFourthEditorGroup': () => focusGroupN(api, 4),
		'workbench.action.focusFifthEditorGroup': () => focusGroupN(api, 5),
		'workbench.action.focusSixthEditorGroup': () => focusGroupN(api, 6),
		'workbench.action.focusSeventhEditorGroup': () => focusGroupN(api, 7),
		'workbench.action.focusEighthEditorGroup': () => focusGroupN(api, 8),
		// 聚焦活动组
		'workbench.action.focusActiveEditorGroup': () => {
			api.groupsApi.activateGroup(api.groupsApi.activeGroupId);
		},
		// ---- P1：布局预设（editorLayout*，无默认键位） ----
		'workbench.action.editorLayoutSingle': () => applyPresetLayout(api, { orientation: 'horizontal', groups: [LEAF] }),
		'workbench.action.editorLayoutTwoColumns': () =>
			applyPresetLayout(api, { orientation: 'horizontal', groups: [LEAF, LEAF] }),
		'workbench.action.editorLayoutThreeColumns': () =>
			applyPresetLayout(api, { orientation: 'horizontal', groups: [LEAF, LEAF, LEAF] }),
		'workbench.action.editorLayoutTwoRows': () => applyPresetLayout(api, { orientation: 'vertical', groups: [LEAF, LEAF] }),
		'workbench.action.editorLayoutThreeRows': () =>
			applyPresetLayout(api, { orientation: 'vertical', groups: [LEAF, LEAF, LEAF] }),
		'workbench.action.editorLayoutTwoByTwoGrid': () =>
			applyPresetLayout(api, {
				orientation: 'horizontal',
				groups: [
					{ orientation: 'vertical', groups: [LEAF, LEAF] },
					{ orientation: 'vertical', groups: [LEAF, LEAF] },
				],
			}),
		// 两列底：上二列 + 下跨列
		'workbench.action.editorLayoutTwoColumnsBottom': () =>
			applyPresetLayout(api, {
				orientation: 'vertical',
				groups: [{ orientation: 'horizontal', groups: [LEAF, LEAF] }, LEAF],
			}),
		// 两行右：左列 + 右二行
		'workbench.action.editorLayoutTwoRowsRight': () =>
			applyPresetLayout(api, {
				orientation: 'horizontal',
				groups: [LEAF, { orientation: 'vertical', groups: [LEAF, LEAF] }],
			}),
		// ---- P1：组尺寸排列 ----
		// 最大化/还原当前组
		'workbench.action.toggleMaximizeEditorGroup': () => {
			api.grid.toggleMaximize(api.groupsApi.activeGroupId);
		},
		// 展开当前组（其余收缩）
		'workbench.action.minimizeOtherEditors': () => {
			api.grid.distributeAll();
			api.grid.toggleMaximize(api.groupsApi.activeGroupId);
		},
		// 均分全部组
		'workbench.action.evenEditorWidths': () => {
			api.grid.distributeAll();
		},
		// 均分与展开间切换（当前已最大化则还原均分，否则展开）
		'workbench.action.toggleEditorWidths': () => {
			if (api.grid.maximizedId != null) {
				api.grid.toggleMaximize(api.grid.maximizedId);
				api.grid.distributeAll();
			} else {
				api.grid.toggleMaximize(api.groupsApi.activeGroupId);
			}
		},
		// ---- P2：组移动/复制/合并（3.4/3.5 命令 id） ----
		// 合并两组 / 合并全部
		'workbench.action.joinTwoGroups': () => {
			api.groupsApi.mergeGroup(neighborOf(api, 'right') ?? neighborOf(api, 'left') ?? '', api.groupsApi.activeGroupId);
		},
		'workbench.action.joinAllGroups': () => {
			api.groupsApi.joinAllGroups();
		},
		// 活动组移动（目标无组时以复制语义新建）
		'workbench.action.moveActiveEditorGroupLeft': () => api.groupsApi.moveGroup(api.groupsApi.activeGroupId, 'left'),
		'workbench.action.moveActiveEditorGroupRight': () => api.groupsApi.moveGroup(api.groupsApi.activeGroupId, 'right'),
		'workbench.action.moveActiveEditorGroupUp': () => api.groupsApi.moveGroup(api.groupsApi.activeGroupId, 'up'),
		'workbench.action.moveActiveEditorGroupDown': () => api.groupsApi.moveGroup(api.groupsApi.activeGroupId, 'down'),
		// 活动组复制
		'workbench.action.duplicateActiveEditorGroupLeft': () => {
			api.groupsApi.copyGroup(api.groupsApi.activeGroupId, 'left');
		},
		'workbench.action.duplicateActiveEditorGroupRight': () => {
			api.groupsApi.copyGroup(api.groupsApi.activeGroupId, 'right');
		},
		'workbench.action.duplicateActiveEditorGroupUp': () => {
			api.groupsApi.copyGroup(api.groupsApi.activeGroupId, 'up');
		},
		'workbench.action.duplicateActiveEditorGroupDown': () => {
			api.groupsApi.copyGroup(api.groupsApi.activeGroupId, 'down');
		},
		// ---- P2：相邻组导航（3.8，焦点移动不迁内容） ----
		'workbench.action.focusLeftGroup': () => focusNeighbor(api, 'left'),
		'workbench.action.focusRightGroup': () => focusNeighbor(api, 'right'),
		'workbench.action.focusAboveGroup': () => focusNeighbor(api, 'up'),
		'workbench.action.focusBelowGroup': () => focusNeighbor(api, 'down'),
		// ---- P2：编辑器跨组/组内移动全量（3.5；目标方向无组时按方向新建） ----
		'workbench.action.moveEditorToLeftGroup': () => moveEditorToDirection(api, 'left'),
		'workbench.action.moveEditorToRightGroup': () => moveEditorToDirection(api, 'right'),
		'workbench.action.moveEditorToAboveGroup': () => moveEditorToDirection(api, 'up'),
		'workbench.action.moveEditorToBelowGroup': () => moveEditorToDirection(api, 'down'),
		'workbench.action.moveEditorToPreviousGroup': () => moveEditorToLeafOffset(api, -1),
		'workbench.action.moveEditorToNextGroup': () => moveEditorToLeafOffset(api, 1),
		'workbench.action.moveEditorToStart': () => moveEditorToEdge(api, 'start'),
		'workbench.action.moveEditorToEnd': () => moveEditorToEdge(api, 'end'),
		// 关闭全部组（交由 glue 走关闭链并裁撤多余组，命令层不直接改组/池状态）
		'workbench.action.closeAllGroups': () => api.onCloseAllGroupsEditors?.(),
		// ---- P2：标签导航与关闭策略（3.7，依赖 glue 回调） ----
		'workbench.action.previousEditor': () => api.onTabNavigate?.({ direction: -1 }),
		'workbench.action.nextEditor': () => api.onTabNavigate?.({ direction: 1 }),
		'workbench.action.previousEditorInGroup': () => api.onTabNavigate?.({ direction: -1 }),
		'workbench.action.nextEditorInGroup': () => api.onTabNavigate?.({ direction: 1 }),
		'workbench.action.moveEditorLeftInGroup': () => api.onTabNavigate?.({ move: -1 }),
		'workbench.action.moveEditorRightInGroup': () => api.onTabNavigate?.({ move: 1 }),
		'workbench.action.openEditorAtIndex1': () => api.onTabNavigate?.({ index: 0 }),
		'workbench.action.openEditorAtIndex2': () => api.onTabNavigate?.({ index: 1 }),
		'workbench.action.openEditorAtIndex3': () => api.onTabNavigate?.({ index: 2 }),
		'workbench.action.openEditorAtIndex4': () => api.onTabNavigate?.({ index: 3 }),
		'workbench.action.openEditorAtIndex5': () => api.onTabNavigate?.({ index: 4 }),
		'workbench.action.openEditorAtIndex6': () => api.onTabNavigate?.({ index: 5 }),
		'workbench.action.openEditorAtIndex7': () => api.onTabNavigate?.({ index: 6 }),
		'workbench.action.openEditorAtIndex8': () => api.onTabNavigate?.({ index: 7 }),
		'workbench.action.openEditorAtIndex9': () => api.onTabNavigate?.({ index: 8 }),
		'workbench.action.closeActiveEditor': () => api.onCloseActiveEditor?.(),
		// 重新打开最近关闭的编辑器（栈由 glue 维护）
		'workbench.action.reopenClosedEditor': () => api.onReopenClosedEditor?.(),
		// ---- diff 编辑器导航（经 glue 路由到活动组 diff 实例） ----
		'workbench.action.compareEditor.nextChange': () => api.onDiffNavigate?.('next'),
		'workbench.action.compareEditor.previousChange': () => api.onDiffNavigate?.('previous'),
		// 可访问差异查看器（F7 / Shift+F7）
		'editor.action.accessibleDiffViewer.next': () => api.onAccessibleDiffViewer?.(true),
		'editor.action.accessibleDiffViewer.prev': () => api.onAccessibleDiffViewer?.(false),
		// 关闭活动组未修改编辑器（Ctrl+K U）
		'workbench.action.closeUnmodifiedEditors': () => api.onCloseUnmodifiedEditors?.(),
		// 关闭活动组全部编辑器（Ctrl+K W；跨组版本 closeAllGroups 键位为 Ctrl+K Ctrl+W）
		'workbench.action.closeEditorsInGroup': () => api.onCloseAllEditorsInActiveGroup?.(),
		// ---- 最近使用标签切换与导航历史（依赖 glue 回调） ----
		'workbench.action.openNextRecentlyUsedEditor': () => api.onOpenRecentTab?.(1),
		'workbench.action.openPreviousRecentlyUsedEditor': () => api.onOpenRecentTab?.(-1),
		'workbench.action.navigateBack': () => api.onNavHistory?.('back'),
		'workbench.action.navigateForward': () => api.onNavHistory?.('forward'),
	};
}

/** 求活动组某方向邻居叶 id（无则 null） */
function neighborOf(api: EditorCommandsApi, direction: GroupDirection): string | null {
	const ids = api.grid.getAllLeafIds();
	const idx = ids.indexOf(api.groupsApi.activeGroupId);
	if (idx < 0) return null;
	const target = direction === 'left' || direction === 'up' ? ids[idx - 1] : ids[idx + 1];
	return target ?? null;
}

/** 聚焦某方向邻居组（无邻居 no-op） */
function focusNeighbor(api: EditorCommandsApi, direction: GroupDirection): void {
	const target = neighborOf(api, direction);
	if (target) {
		api.groupsApi.activateGroup(target);
	}
}

/** 移动活动编辑器到目标方向：相邻组存在则移入，否则由服务按方向新建组承载 */
function moveEditorToDirection(api: EditorCommandsApi, direction: GroupDirection): void {
	const tabId = api.groupsApi.bridgeActiveTabId;
	if (!tabId) return;
	// 方向上最近的邻居叶（getNeighborViews 首元素即紧邻侧）
	const neighbors = getNeighborViews(api.grid.root, api.groupsApi.activeGroupId, direction);
	const target = neighbors[0] ?? null;
	if (target) {
		api.groupsApi.moveEditorToGroup(tabId, { groupId: target });
	} else {
		api.groupsApi.moveEditorToGroup(tabId, { direction });
	}
}

/** 移动活动编辑器到叶序相邻组（offset=±1；无相邻组 no-op） */
function moveEditorToLeafOffset(api: EditorCommandsApi, offset: 1 | -1): void {
	const tabId = api.groupsApi.bridgeActiveTabId;
	if (!tabId) return;
	const ids = api.grid.getAllLeafIds();
	const idx = ids.indexOf(api.groupsApi.activeGroupId);
	const target = offset === -1 ? (idx > 0 ? ids[idx - 1] : null) : idx >= 0 && idx < ids.length - 1 ? ids[idx + 1] : null;
	if (target) {
		api.groupsApi.moveEditorToGroup(tabId, { groupId: target });
	}
}

/** 移动活动编辑器到组内首/尾位（组内换位，不动网格） */
function moveEditorToEdge(api: EditorCommandsApi, edge: 'start' | 'end'): void {
	const tabId = api.groupsApi.bridgeActiveTabId;
	if (!tabId) return;
	const group = api.groupsApi.getGroup(api.groupsApi.activeGroupId);
	if (!group || !group.tabIds.includes(tabId)) return;
	api.groupsApi.reorderTabInGroup(group.id, tabId, edge === 'start' ? 0 : group.tabIds.length - 1);
}

/** 布局叶占位（空对象） */
const LEAF: Record<string, never> = {};

/** 应用预设布局（委托组服务同步组状态） */
function applyPresetLayout(api: EditorCommandsApi, layout: EditorPartLayout): void {
	api.groupsApi.applyGridLayout(layout);
}

/** 聚焦第 N 个叶（前序遍历序；越界 no-op） */
export function focusGroupN(api: EditorCommandsApi, n: number): void {
	const leaves = api.grid.getAllLeafIds();
	if (n >= 1 && n <= leaves.length) {
		api.groupsApi.activateGroup(leaves[n - 1]);
	}
}

/** 键位表类型：规范化描述 → 命令 id */
export type KeybindingTable = Record<string, string>;

/** P0 默认键位（与 delta spec 键位表一致，Windows 平台） */
export const P0_KEYBINDINGS: KeybindingTable = {
	'ctrl+\\': 'workbench.action.splitEditor',
	'ctrl+1': 'workbench.action.focusFirstEditorGroup',
	'ctrl+2': 'workbench.action.focusSecondEditorGroup',
	'ctrl+3': 'workbench.action.focusThirdEditorGroup',
	'ctrl+4': 'workbench.action.focusFourthEditorGroup',
	'ctrl+5': 'workbench.action.focusFifthEditorGroup',
	'ctrl+6': 'workbench.action.focusSixthEditorGroup',
	'ctrl+7': 'workbench.action.focusSeventhEditorGroup',
	'ctrl+8': 'workbench.action.focusEighthEditorGroup',
	// ---- P2 全量键位补全（Windows；chord 键位 Ctrl+K 系列在 useEditorKeybindings 内独立处理） ----
	'ctrl+pageup': 'workbench.action.previousEditor',
	'ctrl+pagedown': 'workbench.action.nextEditor',
	'ctrl+shift+pageup': 'workbench.action.moveEditorLeftInGroup',
	'ctrl+shift+pagedown': 'workbench.action.moveEditorRightInGroup',
	'alt+1': 'workbench.action.openEditorAtIndex1',
	'alt+2': 'workbench.action.openEditorAtIndex2',
	'alt+3': 'workbench.action.openEditorAtIndex3',
	'alt+4': 'workbench.action.openEditorAtIndex4',
	'alt+5': 'workbench.action.openEditorAtIndex5',
	'alt+6': 'workbench.action.openEditorAtIndex6',
	'alt+7': 'workbench.action.openEditorAtIndex7',
	'alt+8': 'workbench.action.openEditorAtIndex8',
	'alt+9': 'workbench.action.openEditorAtIndex9',
	'ctrl+w': 'workbench.action.closeActiveEditor',
	// ---- P2 chord 键位（ctrl+k 前导两段式）与组移动/重开（Windows 默认） ----
	'ctrl+k arrowleft': 'workbench.action.moveEditorToLeftGroup',
	'ctrl+k arrowright': 'workbench.action.moveEditorToRightGroup',
	'ctrl+k arrowup': 'workbench.action.moveEditorToAboveGroup',
	'ctrl+k arrowdown': 'workbench.action.moveEditorToBelowGroup',
	'ctrl+k ctrl+arrowleft': 'workbench.action.focusLeftGroup',
	'ctrl+k ctrl+arrowright': 'workbench.action.focusRightGroup',
	'ctrl+k ctrl+arrowup': 'workbench.action.focusAboveGroup',
	'ctrl+k ctrl+arrowdown': 'workbench.action.focusBelowGroup',
	'ctrl+k shift+arrowleft': 'workbench.action.moveEditorToPreviousGroup',
	'ctrl+k shift+arrowright': 'workbench.action.moveEditorToNextGroup',
	'ctrl+k w': 'workbench.action.closeEditorsInGroup',
	'ctrl+k ctrl+w': 'workbench.action.closeAllGroups',
	'ctrl+k u': 'workbench.action.closeUnmodifiedEditors',
	// ---- diff 编辑器导航与可访问差异查看器（Windows 默认） ----
	'alt+f5': 'workbench.action.compareEditor.nextChange',
	'alt+shift+f5': 'workbench.action.compareEditor.previousChange',
	f7: 'editor.action.accessibleDiffViewer.next',
	'shift+f7': 'editor.action.accessibleDiffViewer.prev',
	'ctrl+shift+t': 'workbench.action.reopenClosedEditor',
	// ---- 最近使用标签切换与导航历史（Windows/Linux 默认） ----
	// info ctrl+tab / ctrl+shift+tab 由工作区级「按住预览」键序接管（keydown 循环 + keyup 确认），
	// info 此处不注册直切键位，避免同一次按键双通道分发
	'alt+arrowleft': 'workbench.action.navigateBack',
	'alt+arrowright': 'workbench.action.navigateForward',
};

/** 规范化键盘事件为「ctrl+alt+shift+meta+key」描述（复用 canonical 归一） */
export function normalizeKeyEvent(e: KeyboardEvent): string {
	const parts: string[] = [];
	if (e.ctrlKey) parts.push('ctrl');
	if (e.altKey) parts.push('alt');
	if (e.shiftKey) parts.push('shift');
	if (e.metaKey) parts.push('meta');
	parts.push(e.key === ' ' ? 'space' : e.key);
	return canonicalKeyId(parts.join('+'));
}

/** 键位分发器工厂：键位表 → 事件处理器（纯函数，供 hook 与测试复用） */
export function keybindingsToHandler(
	table: KeybindingTable
): (e: KeyboardEvent, api: EditorCommandsApi, dispatch: (id: string) => void) => void {
	return (e, _api, dispatch) => {
		const id = table[normalizeKeyEvent(e)];
		if (id) {
			e.preventDefault();
			e.stopPropagation();
			dispatch(id);
		}
	};
}

/** 两段式 chord 键位分发器工厂：支持「前导段 + 第二段」组合键位与普通单段键位 */
export function createChordKeybindingHandler(
	table: KeybindingTable
): (e: KeyboardEvent, api: EditorCommandsApi, dispatch: (id: string) => void) => void {
	/** chord 等待中的前导段描述（null=非 chord 状态） */
	let pendingPrefix: string | null = null;
	return (e, _api, dispatch) => {
		const norm = normalizeKeyEvent(e);
		if (pendingPrefix == null) {
			// 单段键位精确命中
			const id = table[norm];
			if (id) {
				e.preventDefault();
				e.stopPropagation();
				dispatch(id);
				return;
			}
			// 命中 chord 前导：拦截事件并进入等待态
			const prefix = `${norm} `;
			if (Object.keys(table).some((k) => k.startsWith(prefix))) {
				e.preventDefault();
				e.stopPropagation();
				pendingPrefix = norm;
			}
			return;
		}
		// 第二段：组合查询后复位（未命中吞事件不分发）
		const combined = `${pendingPrefix} ${norm}`;
		pendingPrefix = null;
		e.preventDefault();
		e.stopPropagation();
		const id = table[combined];
		if (id) {
			dispatch(id);
		}
	};
}

/** 编辑器键位 hook：window keydown 捕获 → 命令分发（含 chord 两段式） */
export function useEditorKeybindings(api: EditorCommandsApi): void {
	useEffect(() => {
		const cmds = createEditorCommands(api);
		const handler = createChordKeybindingHandler(P0_KEYBINDINGS);
		const onKeyDown = (e: KeyboardEvent): void => {
			handler(e, api, (id) => cmds[id]?.());
		};
		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('keydown', onKeyDown, true);
		};
	}, [api]);
}
