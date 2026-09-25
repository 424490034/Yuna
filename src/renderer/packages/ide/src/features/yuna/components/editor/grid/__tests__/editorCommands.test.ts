import {
	createChordKeybindingHandler,
	createEditorCommands,
	focusGroupN,
	keybindingsToHandler,
	normalizeKeyEvent,
	P0_KEYBINDINGS,
	type EditorCommandsApi,
} from '../editorCommands';
import { addView, createGrid, type GridBranch } from '../gridModel';

/** 构造三列横排真实 grid 根节点（g1/g2/g3） */
function mkRoot(): GridBranch {
	let root = createGrid('g1');
	root = addView(root, 'g1', 'right', 'g2') as GridBranch;
	root = addView(root, 'g2', 'right', 'g3') as GridBranch;
	return root;
}

/** 构造 mock api */
function mkApi(overrides: Partial<EditorCommandsApi> = {}): EditorCommandsApi & {
	addGroup: jest.Mock;
	activateGroup: jest.Mock;
	removeGroup: jest.Mock;
	moveEditorToGroup: jest.Mock;
	setActiveEditor: jest.Mock;
	reorderTabInGroup: jest.Mock;
	mergeGroup: jest.Mock;
} {
	const addGroup = jest.fn(() => 'gNew');
	const activateGroup = jest.fn();
	const removeGroup = jest.fn();
	const moveEditorToGroup = jest.fn();
	const setActiveEditor = jest.fn();
	const reorderTabInGroup = jest.fn();
	const mergeGroup = jest.fn();
	return {
		grid: {
			root: mkRoot(),
			addView: jest.fn(),
			removeView: jest.fn(),
			getAllLeafIds: () => ['g1', 'g2', 'g3'],
		} as unknown as EditorCommandsApi['grid'],
		groupsApi: {
			activeGroupId: 'g1',
			bridgeActiveTabId: 'tab:a',
			getGroup: jest.fn(),
			activateGroup,
			removeGroup,
			addGroup,
			moveEditorToGroup,
			setActiveEditor,
			reorderTabInGroup,
			mergeGroup,
		} as unknown as EditorCommandsApi['groupsApi'],
		openSideBySideDirection: 'right',
		...overrides,
		addGroup,
		activateGroup,
		removeGroup,
		moveEditorToGroup,
		setActiveEditor,
		reorderTabInGroup,
		mergeGroup,
	} as EditorCommandsApi & {
		addGroup: jest.Mock;
		activateGroup: jest.Mock;
		removeGroup: jest.Mock;
		moveEditorToGroup: jest.Mock;
		setActiveEditor: jest.Mock;
		reorderTabInGroup: jest.Mock;
		mergeGroup: jest.Mock;
	};
}

describe('editorCommands', () => {
	it('splitEditor 按默认方向拆分（copy+distribute 语义由服务处理）', () => {
		const api = mkApi();
		const cmds = createEditorCommands(api);
		cmds['workbench.action.splitEditor']();
		expect(api.addGroup).toHaveBeenCalledWith('g1', 'right', { copy: true, distribute: false });
	});

	it('splitEditorOrthogonal 拆分方向为默认正交', () => {
		const api = mkApi();
		const cmds = createEditorCommands(api);
		cmds['workbench.action.splitEditorOrthogonal']();
		expect(api.addGroup).toHaveBeenCalledWith('g1', 'down', { copy: true, distribute: false });
	});

	it('splitSizing=distribute 时均分策略透传服务', () => {
		const api = mkApi({ splitSizing: 'distribute' });
		const cmds = createEditorCommands(api);
		cmds['workbench.action.splitEditor']();
		expect(api.addGroup).toHaveBeenCalledWith('g1', 'right', { copy: true, distribute: true });
	});

	it('方向拆分命令逐项对齐', () => {
		const api = mkApi();
		const cmds = createEditorCommands(api);
		cmds['workbench.action.splitEditorLeft']();
		cmds['workbench.action.splitEditorUp']();
		expect(api.addGroup).toHaveBeenNthCalledWith(1, 'g1', 'left', { copy: true, distribute: false });
		expect(api.addGroup).toHaveBeenNthCalledWith(2, 'g1', 'up', { copy: true, distribute: false });
	});

	it('openSideBySideDirection=down 时默认拆分为 down、正交为 right', () => {
		const api = mkApi({ openSideBySideDirection: 'down' });
		const cmds = createEditorCommands(api);
		cmds['workbench.action.splitEditor']();
		cmds['workbench.action.splitEditorOrthogonal']();
		expect(api.addGroup).toHaveBeenNthCalledWith(1, 'g1', 'down', { copy: true, distribute: false });
		expect(api.addGroup).toHaveBeenNthCalledWith(2, 'g1', 'right', { copy: true, distribute: false });
	});

	it('closeGroup 关闭活动组', () => {
		const api = mkApi();
		const cmds = createEditorCommands(api);
		cmds['workbench.action.closeGroup']();
		expect(api.removeGroup).toHaveBeenCalledWith('g1');
	});

	it('focusGroupN 按叶序聚焦；仅 n=count+1 允许新建下一组，更远越界 no-op', () => {
		const api = mkApi();
		focusGroupN(api, 1);
		expect(api.activateGroup).toHaveBeenCalledWith('g1');
		focusGroupN(api, 3);
		expect(api.activateGroup).toHaveBeenCalledWith('g3');
		// 越界一格（n=count+1）：从最后一组按默认方向新建空组（不复制编辑器）
		focusGroupN(api, 4);
		expect(api.addGroup).toHaveBeenCalledWith('g3', 'right', {});
		// 更远越界：no-op（不新建）
		(api.addGroup as jest.Mock).mockClear();
		focusGroupN(api, 7);
		expect(api.addGroup).not.toHaveBeenCalled();
	});

	it('joinTwoGroups：活动组并入方向邻居（RIGHT→DOWN→LEFT→UP 序列）', () => {
		const api = mkApi();
		const cmds = createEditorCommands(api);
		cmds['workbench.action.joinTwoGroups']();
		expect(api.mergeGroup).toHaveBeenCalledWith('g1', 'g2');
	});

	it('focusSecondEditorGroup 聚焦第 2 组', () => {
		const api = mkApi();
		const cmds = createEditorCommands(api);
		cmds['workbench.action.focusSecondEditorGroup']();
		expect(api.activateGroup).toHaveBeenCalledWith('g2');
	});

	it('normalizeKeyEvent 规范化修饰键顺序', () => {
		expect(
			normalizeKeyEvent({
				key: 'A',
				ctrlKey: true,
				altKey: true,
				shiftKey: false,
				metaKey: false,
			} as KeyboardEvent)
		).toBe('ctrl+alt+a');
	});

	it('键位分发：命中表项拦截并 dispatch；未命中不拦截', () => {
		const handler = keybindingsToHandler({
			'ctrl+\\': 'workbench.action.splitEditor',
		});
		const api = mkApi();
		const dispatch = jest.fn();
		const preventDefault = jest.fn();
		const stopPropagation = jest.fn();
		handler(
			{ key: '\\', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, preventDefault, stopPropagation } as unknown as KeyboardEvent,
			api,
			dispatch
		);
		expect(dispatch).toHaveBeenCalledWith('workbench.action.splitEditor');
		expect(preventDefault).toHaveBeenCalled();

		const pd2 = jest.fn();
		const sp2 = jest.fn();
		handler(
			{ key: 'x', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: pd2, stopPropagation: sp2 } as unknown as KeyboardEvent,
			api,
			dispatch
		);
		expect(dispatch).toHaveBeenCalledTimes(1);
		expect(pd2).not.toHaveBeenCalled();
	});

	it('moveEditorTo 方向命令：相邻组存在则移入，否则按方向新建', () => {
		const api = mkApi();
		const cmds = createEditorCommands(api);
		// g1 左/上/下无组 → 按方向新建
		cmds['workbench.action.moveEditorToLeftGroup']();
		cmds['workbench.action.moveEditorToAboveGroup']();
		cmds['workbench.action.moveEditorToBelowGroup']();
		expect(api.moveEditorToGroup).toHaveBeenNthCalledWith(1, 'tab:a', { direction: 'left' });
		expect(api.moveEditorToGroup).toHaveBeenNthCalledWith(2, 'tab:a', { direction: 'up' });
		expect(api.moveEditorToGroup).toHaveBeenNthCalledWith(3, 'tab:a', { direction: 'down' });
		// g1 右邻 g2 存在 → 直接移入
		cmds['workbench.action.moveEditorToRightGroup']();
		expect(api.moveEditorToGroup).toHaveBeenNthCalledWith(4, 'tab:a', { groupId: 'g2' });
	});

	it('moveEditorToPreviousGroup/NextGroup：叶序相邻移入；无相邻按方向新建组', () => {
		const api = mkApi();
		const cmds = createEditorCommands(api);
		// g1 无前序组 → previous 按首选方向(right)的反方向新建
		cmds['workbench.action.moveEditorToPreviousGroup']();
		expect(api.moveEditorToGroup).toHaveBeenCalledWith('tab:a', { direction: 'left' });
		// g1 的后序组是 g2 → 移入
		cmds['workbench.action.moveEditorToNextGroup']();
		expect(api.moveEditorToGroup).toHaveBeenCalledWith('tab:a', { groupId: 'g2' });
	});

	it('moveEditorToStart/ToEnd：组内首尾换位', () => {
		const api = mkApi();
		(api.groupsApi.getGroup as jest.Mock).mockReturnValue({
			id: 'g1',
			tabIds: ['tab:b', 'tab:c', 'tab:a'],
			activeTabId: 'tab:a',
			mru: [],
		});
		const cmds = createEditorCommands(api);
		cmds['workbench.action.moveEditorToStart']();
		expect(api.reorderTabInGroup).toHaveBeenCalledWith('g1', 'tab:a', 0);
		cmds['workbench.action.moveEditorToEnd']();
		expect(api.reorderTabInGroup).toHaveBeenCalledWith('g1', 'tab:a', 2);
	});

	it('closeAllGroups：逐组关闭编辑器并仅保留首组', () => {
		const api = mkApi();
		const closeAllEditorsInGroup = jest.fn();
		(api.groupsApi as unknown as Record<string, unknown>).groups = [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }];
		(api.groupsApi as unknown as Record<string, unknown>).closeAllEditorsInGroup = closeAllEditorsInGroup;
		const cmds = createEditorCommands(api);
		cmds['workbench.action.closeAllGroups']();
		expect(closeAllEditorsInGroup).toHaveBeenCalledTimes(3);
		expect(api.removeGroup).toHaveBeenCalledTimes(2);
	});

	it('reopenClosedEditor 走 glue 回调；next/previousEditorInGroup 走导航回调', () => {
		const onReopenClosedEditor = jest.fn();
		const onTabNavigate = jest.fn();
		const api = mkApi({ onReopenClosedEditor, onTabNavigate });
		const cmds = createEditorCommands(api);
		cmds['workbench.action.reopenClosedEditor']();
		expect(onReopenClosedEditor).toHaveBeenCalledTimes(1);
		cmds['workbench.action.nextEditorInGroup']();
		cmds['workbench.action.previousEditorInGroup']();
		expect(onTabNavigate).toHaveBeenNthCalledWith(1, { direction: 1 });
		expect(onTabNavigate).toHaveBeenNthCalledWith(2, { direction: -1 });
	});

	it('P2 键位补全：chord 组聚焦/组移动/reopen/关闭全部组', () => {
		// Ctrl+K 方向 = 移动活动组（组整体移动，非移动编辑器）
		expect(P0_KEYBINDINGS['ctrl+k arrowleft']).toBe('workbench.action.moveActiveEditorGroupLeft');
		expect(P0_KEYBINDINGS['ctrl+k arrowright']).toBe('workbench.action.moveActiveEditorGroupRight');
		expect(P0_KEYBINDINGS['ctrl+k arrowup']).toBe('workbench.action.moveActiveEditorGroupUp');
		expect(P0_KEYBINDINGS['ctrl+k arrowdown']).toBe('workbench.action.moveActiveEditorGroupDown');
		// Ctrl+K Ctrl+方向 = 焦点邻居组
		expect(P0_KEYBINDINGS['ctrl+k ctrl+arrowleft']).toBe('workbench.action.focusLeftGroup');
		expect(P0_KEYBINDINGS['ctrl+k ctrl+arrowright']).toBe('workbench.action.focusRightGroup');
		expect(P0_KEYBINDINGS['ctrl+k ctrl+arrowup']).toBe('workbench.action.focusAboveGroup');
		expect(P0_KEYBINDINGS['ctrl+k ctrl+arrowdown']).toBe('workbench.action.focusBelowGroup');
		// Ctrl+Alt+方向 = 移动编辑器到前/后组
		expect(P0_KEYBINDINGS['ctrl+alt+arrowleft']).toBe('workbench.action.moveEditorToPreviousGroup');
		expect(P0_KEYBINDINGS['ctrl+alt+arrowright']).toBe('workbench.action.moveEditorToNextGroup');
		// Ctrl+K W = 关闭组内全部编辑器（组保留）；Ctrl+K Ctrl+W = 关闭全部编辑器；Ctrl+K Ctrl+Shift+W = 关闭全部组
		expect(P0_KEYBINDINGS['ctrl+k w']).toBe('workbench.action.closeEditorsInGroup');
		expect(P0_KEYBINDINGS['ctrl+k ctrl+w']).toBe('workbench.action.closeAllEditors');
		expect(P0_KEYBINDINGS['ctrl+k ctrl+shift+w']).toBe('workbench.action.closeAllGroups');
		// Ctrl+K Ctrl+\ = 正交拆分；Ctrl+K Ctrl+M = 最大化切换；Ctrl+K Ctrl+PageUp/Down = 组内前/后标签
		expect(P0_KEYBINDINGS['ctrl+k ctrl+\\']).toBe('workbench.action.splitEditorOrthogonal');
		expect(P0_KEYBINDINGS['ctrl+k ctrl+m']).toBe('workbench.action.toggleMaximizeEditorGroup');
		expect(P0_KEYBINDINGS['ctrl+k ctrl+pageup']).toBe('workbench.action.previousEditorInGroup');
		expect(P0_KEYBINDINGS['ctrl+k ctrl+pagedown']).toBe('workbench.action.nextEditorInGroup');
		expect(P0_KEYBINDINGS['ctrl+shift+t']).toBe('workbench.action.reopenClosedEditor');
	});

	it('chord 键位：ctrl+k 前导等待后组合分发', () => {
		const handler = createChordKeybindingHandler({
			'ctrl+k ctrl+arrowleft': 'workbench.action.focusLeftGroup',
			'ctrl+k arrowleft': 'workbench.action.moveEditorToLeftGroup',
		});
		const api = mkApi();
		const dispatch = jest.fn();
		const pd = jest.fn();
		const sp = jest.fn();
		const mkEvt = (key: string, mods: Partial<KeyboardEvent> = {}) =>
			({
				key,
				ctrlKey: false,
				shiftKey: false,
				altKey: false,
				metaKey: false,
				preventDefault: pd,
				stopPropagation: sp,
				...mods,
			} as unknown as KeyboardEvent);
		// 前导 ctrl+k：拦截但不分发（进入 chord 等待）
		handler(mkEvt('k', { ctrlKey: true }), api, dispatch);
		expect(dispatch).not.toHaveBeenCalled();
		expect(pd).toHaveBeenCalled();
		// 第二段 arrowleft（无 ctrl）：分发组移动
		handler(mkEvt('ArrowLeft'), api, dispatch);
		expect(dispatch).toHaveBeenCalledWith('workbench.action.moveEditorToLeftGroup');
	});

	it('chord 未命中第二段：吞事件且不分发，chord 状态复位', () => {
		const handler = createChordKeybindingHandler({
			'ctrl+k ctrl+arrowleft': 'workbench.action.focusLeftGroup',
		});
		const api = mkApi();
		const dispatch = jest.fn();
		const pd = jest.fn();
		const sp = jest.fn();
		const mkEvt = (key: string, mods: Partial<KeyboardEvent> = {}) =>
			({
				key,
				ctrlKey: false,
				shiftKey: false,
				altKey: false,
				metaKey: false,
				preventDefault: pd,
				stopPropagation: sp,
				...mods,
			} as unknown as KeyboardEvent);
		handler(mkEvt('k', { ctrlKey: true }), api, dispatch);
		handler(mkEvt('x', { ctrlKey: true }), api, dispatch);
		expect(dispatch).not.toHaveBeenCalled();
		// chord 复位后单键恢复匹配
		handler(mkEvt('ArrowLeft'), api, dispatch);
		expect(dispatch).not.toHaveBeenCalled();
	});
});
