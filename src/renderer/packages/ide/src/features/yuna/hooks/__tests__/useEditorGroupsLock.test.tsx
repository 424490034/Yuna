import { act, renderHook } from '@testing-library/react';
import { useGridLayout } from '../../../../../../agent-chat/src/components/editor/grid/useGridLayout';
import { resolveOpenTargetGroupId, useEditorGroupsCore } from '../../../../../../agent-chat/src/hooks/useEditorGroups';
import type { EditorGroupModel } from '../../../../../../agent-chat/src/hooks/useEditorGroups';

/** 组装 grid + groups；G 为最新服务 API 引用 */
function setup() {
	const grid = renderHook(() => useGridLayout('g1'));
	const groups = renderHook(() => useEditorGroupsCore({ openTabs: [], grid: grid.result.current }));
	return { grid, groups };
}

describe('resolveOpenTargetGroupId（锁定组打开回落）', () => {
	/** 组工厂 */
	const mkGroup = (id: string, locked?: boolean): EditorGroupModel => ({
		id,
		tabIds: [],
		activeTabId: null,
		mru: [],
		...(locked ? { locked } : {}),
	});

	it('活动组未锁定：直接返回活动组', () => {
		const groups = [mkGroup('g1'), mkGroup('g2')];
		expect(resolveOpenTargetGroupId(groups, 'g2', ['g1', 'g2'])).toBe('g2');
	});

	it('活动组锁定：按叶序回落到第一个未锁定组', () => {
		const groups = [mkGroup('g1', true), mkGroup('g2'), mkGroup('g3')];
		expect(resolveOpenTargetGroupId(groups, 'g1', ['g3', 'g2', 'g1'])).toBe('g3');
	});

	it('活动组锁定且叶序在前组也锁定：跳过锁定组继续回落', () => {
		const groups = [mkGroup('g1', true), mkGroup('g2', true), mkGroup('g3')];
		expect(resolveOpenTargetGroupId(groups, 'g2', ['g1', 'g2', 'g3'])).toBe('g3');
	});

	it('全部锁定：返回 null（由调用方新建未锁定组）', () => {
		const groups = [mkGroup('g1', true), mkGroup('g2', true)];
		expect(resolveOpenTargetGroupId(groups, 'g1', ['g1', 'g2'])).toBeNull();
	});

	it('活动组不存在：返回 null', () => {
		const groups = [mkGroup('g1')];
		expect(resolveOpenTargetGroupId(groups, 'gx', ['g1'])).toBeNull();
	});
});

describe('useEditorGroupsCore 组锁定', () => {
	it('toggleGroupLock 翻转组 locked 标记（其余组不受影响）', () => {
		const { groups } = setup();
		let g2 = '';
		act(() => {
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			groups.result.current.toggleGroupLock(g2);
		});
		expect(groups.result.current.getGroup(g2)?.locked).toBe(true);
		expect(groups.result.current.getGroup('g1')?.locked).toBeUndefined();
		act(() => {
			groups.result.current.toggleGroupLock(g2);
		});
		expect(groups.result.current.getGroup(g2)?.locked).toBe(false);
	});
});
