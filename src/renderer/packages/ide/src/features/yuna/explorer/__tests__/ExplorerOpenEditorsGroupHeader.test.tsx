/**
 * ExplorerOpenEditorsGroupHeader 测试 — 关闭组按钮的 loading/禁用态：
 * closing 命中时按钮显示关闭中标记、禁用并阻止重复点击；未命中时正常回传组标识。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import {
	ExplorerOpenEditorsGroupHeader,
	type ExplorerOpenEditorsGroupHeaderProps,
} from '../../../../../../agent-chat/src/explorer/components/ExplorerOpenEditorsGroupHeader';

/** 渲染组头（useI18n 需要 Provider 包裹） */
function renderHeader(overrides: Partial<ExplorerOpenEditorsGroupHeaderProps> = {}): void {
	render(
		<I18nProvider>
			<ExplorerOpenEditorsGroupHeader label="组 1" groupId="g1" onCloseGroup={jest.fn()} {...overrides} />
		</I18nProvider>,
	);
}

describe('关闭组按钮 loading 态', () => {
	it('关闭中：按钮禁用并显示关闭中标记', () => {
		renderHeader({ closing: true });
		const button = screen.getByLabelText('正在关闭…');
		expect(button).toBeDisabled();
		expect(button).toHaveAttribute('aria-busy', 'true');
		expect(screen.queryByLabelText('关闭组')).toBeNull();
	});

	it('未关闭中：按钮可用并回传组标识', () => {
		const onCloseGroup = jest.fn();
		renderHeader({ onCloseGroup });
		const button = screen.getByLabelText('关闭组');
		expect(button).not.toBeDisabled();
		expect(button).toHaveAttribute('aria-busy', 'false');
		fireEvent.click(button);
		expect(onCloseGroup).toHaveBeenCalledWith('g1');
	});

	it('关闭中点击被忽略', () => {
		const onCloseGroup = jest.fn();
		renderHeader({ closing: true, onCloseGroup });
		fireEvent.click(screen.getByLabelText('正在关闭…'));
		expect(onCloseGroup).not.toHaveBeenCalled();
	});
});
