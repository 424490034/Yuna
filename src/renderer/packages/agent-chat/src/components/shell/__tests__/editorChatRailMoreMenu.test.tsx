/**
 * EditorChatRail 更多菜单守卫测试：
 * 宿主未提供任何菜单项时不渲染「更多」按钮；有菜单项时按钮出现且点击展示菜单项。
 */
import { useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { createTranslate } from '../../../i18n';
import { EditorChatRail, type EditorChatRailProps } from '../EditorChatRail';

/** 构造最小可渲染属性 */
function makeProps(overrides: Partial<EditorChatRailProps> = {}): EditorChatRailProps {
	const t = createTranslate('zh-CN');
	return {
		t,
		threadsChrono: [],
		currentId: null,
		onSelectThread: jest.fn(),
		onNewThread: jest.fn(),
		historyOpen: false,
		setHistoryOpen: jest.fn(),
		moreOpen: false,
		setMoreOpen: jest.fn(),
		historyMenuRef: { current: null },
		moreMenuRef: { current: null },
		threadSearch: '',
		onThreadSearchChange: jest.fn(),
		todayThreads: [],
		earlierThreads: [],
		renderThreadItem: () => null,
		moreMenuItems: [],
		...overrides,
	};
}

describe('EditorChatRail 更多菜单', () => {
	// 空菜单项（嵌入抽屉场景）不渲染「更多」按钮
	it('moreMenuItems 为空时不渲染更多按钮', () => {
		render(<EditorChatRail {...makeProps()} />);
		expect(screen.queryByLabelText('更多')).toBeNull();
		expect(screen.getByLabelText('对话列表')).toBeTruthy();
	});

	// 有菜单项时按钮渲染，宿主受控展开后展示菜单项
	it('moreMenuItems 非空时渲染按钮与菜单项', () => {
		const onSelect = jest.fn();
		const Host = () => {
			const moreMenuRef = useRef<HTMLDivElement | null>(null);
			return (
				<EditorChatRail
					{...makeProps({
						moreOpen: true,
						moreMenuRef,
						moreMenuItems: [{ key: 'plan', label: '查看计划', onSelect }],
					})}
				/>
			);
		};
		render(<Host />);
		expect(screen.getByLabelText('更多')).toBeTruthy();
		fireEvent.click(screen.getByRole('menuitem', { name: '查看计划' }));
		expect(onSelect).toHaveBeenCalledTimes(1);
	});
});
