/**
 * useScmMainBranchList 测试：分支右键菜单顺序与合并/变基/删除动作接线。
 */

import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { I18nProvider, useI18n } from '../../../../i18n';
import type { ScmWriteActions } from '../../../../hooks/useScmWriteActions';
import { useScmMainBranchList } from '../useScmMainBranchList';

/** 语言 Provider 包装 */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 构造右键事件桩 */
function makeEvent(): ReactMouseEvent {
	return {
		preventDefault: jest.fn(),
		stopPropagation: jest.fn(),
		clientX: 12,
		clientY: 34,
	} as unknown as ReactMouseEvent;
}

/** 构造分支动作桩 */
function makeActions() {
	const actions = {
		mergeBranch: jest.fn(async () => true),
		rebaseBranch: jest.fn(async () => true),
		renameBranch: jest.fn(async () => true),
		createBranch: jest.fn(async () => true),
		requestDeleteBranch: jest.fn(),
	};
	return { actions, typed: actions as unknown as ScmWriteActions };
}

/** 渲染主项目分支列表 hook */
function renderList(current: string, typed: ScmWriteActions, onCheckout = jest.fn()) {
	const hook = renderHook(() => useScmMainBranchList({ current, onCheckout, actions: typed }), {
		wrapper,
	});
	const i18n = renderHook(() => useI18n(), { wrapper });
	return { hook, onCheckout, t: i18n.result.current.t };
}

describe('useScmMainBranchList 分支菜单', () => {
	it('非当前分支按检出、合并、变基、重命名、删除排序', () => {
		const { actions, typed } = makeActions();
		const { hook } = renderList('main', typed);

		act(() => {
			hook.result.current.openMenu('dev', makeEvent());
		});

		expect(hook.result.current.menuItems.map((item) => item.key)).toEqual([
			'checkout',
			'merge',
			'rebase',
			'rename',
			'delete',
		]);
		expect(actions.mergeBranch).not.toHaveBeenCalled();
	});

	it('合并、变基与删除分别接线到写操作', () => {
		const { actions, typed } = makeActions();
		const { hook } = renderList('main', typed);

		act(() => {
			hook.result.current.openMenu('dev', makeEvent());
		});
		const items = hook.result.current.menuItems;
		act(() => {
			items.find((item) => item.key === 'merge')?.onClick?.();
			items.find((item) => item.key === 'rebase')?.onClick?.();
			items.find((item) => item.key === 'delete')?.onClick?.();
		});

		expect(actions.mergeBranch).toHaveBeenCalledWith('dev');
		expect(actions.rebaseBranch).toHaveBeenCalledWith('dev');
		expect(actions.requestDeleteBranch).toHaveBeenCalledWith('dev', false);
	});

	it('合并与变基文案使用国际化键', () => {
		const { typed } = makeActions();
		const { hook, t } = renderList('main', typed);

		act(() => {
			hook.result.current.openMenu('dev', makeEvent());
		});
		const items = hook.result.current.menuItems;

		expect(items.find((item) => item.key === 'merge')?.label).toBe(t('scm.action.mergeBranch'));
		expect(items.find((item) => item.key === 'rebase')?.label).toBe(t('scm.action.rebaseBranch'));
	});

	it('当前分支只保留检出菜单项', () => {
		const { typed } = makeActions();
		const { hook } = renderList('main', typed);

		act(() => {
			hook.result.current.openMenu('main', makeEvent());
		});

		expect(hook.result.current.menuItems.map((item) => item.key)).toEqual(['checkout']);
	});
});

describe('useScmMainBranchList 新建分支聚焦', () => {
	it('请求聚焦时展开列表并递增信号，消费后归零', () => {
		const { typed } = makeActions();
		const { hook } = renderList('main', typed);

		expect(hook.result.current.open).toBe(false);
		expect(hook.result.current.newFocusToken).toBe(0);

		act(() => {
			hook.result.current.requestNewFocus();
		});
		expect(hook.result.current.open).toBe(true);
		expect(hook.result.current.newFocusToken).toBe(1);

		act(() => {
			hook.result.current.consumeNewFocus();
		});
		expect(hook.result.current.newFocusToken).toBe(0);
	});

	it('已展开时请求聚焦不收起列表', () => {
		const { typed } = makeActions();
		const { hook } = renderList('main', typed);

		act(() => {
			hook.result.current.toggle();
		});
		act(() => {
			hook.result.current.requestNewFocus();
		});

		expect(hook.result.current.open).toBe(true);
		expect(hook.result.current.newFocusToken).toBe(1);
	});
});
