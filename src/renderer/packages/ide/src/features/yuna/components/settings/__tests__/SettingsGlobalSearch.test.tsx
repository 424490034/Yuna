/**
 * SettingsGlobalSearch.test — 搜索框交互：分组展示、空态、选择跳转、清除/Esc 恢复与防抖。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsGlobalSearch } from '../../../../../../../agent-chat/src/components/settings/SettingsGlobalSearch';

/** 渲染搜索框并返回输入框与跳转监听 */
function renderSearch() {
	const onNavigate = jest.fn();
	const view = render(
		<I18nProvider>
			<SettingsGlobalSearch onNavigate={onNavigate} />
		</I18nProvider>,
	);
	const input = screen.getByRole('searchbox');
	return { onNavigate, input, view };
}

describe('设置页全局搜索框', () => {
	it('搜索字段使用独立样式类，避免与搜索设置面板字段布局冲突', () => {
		const { input } = renderSearch();

		expect(input.closest('.ref-settings-global-search-field')).not.toBeNull();
		expect(input.closest('.ref-settings-search-field')).toBeNull();
	});

	it('按标题命中并展示页面分组', async () => {
		const { input } = renderSearch();
		fireEvent.change(input, { target: { value: '外观' } });

		expect(await screen.findByText('外观')).toBeInTheDocument();
		expect(screen.getByText('通用')).toBeInTheDocument();
	});

	it('按描述命中分区', async () => {
		const { input } = renderSearch();
		fireEvent.change(input, { target: { value: '字体外观' } });

		expect(await screen.findByText('外观')).toBeInTheDocument();
	});

	it('按关键标识命中页面', async () => {
		const { input } = renderSearch();
		fireEvent.change(input, { target: { value: 'sessionTransfer' } });

		expect(await screen.findByText('会话传输')).toBeInTheDocument();
	});

	it('无结果时展示空态', async () => {
		const { input } = renderSearch();
		fireEvent.change(input, { target: { value: 'zzzzzz' } });

		expect(await screen.findByText('未找到匹配的设置项')).toBeInTheDocument();
	});

	it('选择分区结果跳转并清空搜索', async () => {
		const { input, onNavigate } = renderSearch();
		fireEvent.change(input, { target: { value: '语言服务器' } });

		const option = await screen.findByRole('option', { name: /语言服务器/ });
		fireEvent.click(option);

		expect(onNavigate).toHaveBeenCalledTimes(1);
		expect(onNavigate).toHaveBeenCalledWith({ nav: 'tools', tab: 'languageServers' });
		expect(input).toHaveValue('');
	});

	it('清除按钮恢复初始状态', async () => {
		const { input } = renderSearch();
		fireEvent.change(input, { target: { value: '外观' } });
		await screen.findByText('通用');

		fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));

		expect(input).toHaveValue('');
		expect(screen.queryByText('通用')).toBeNull();
	});

	it('Esc 清空搜索且不触发跳转', async () => {
		const { input, onNavigate } = renderSearch();
		fireEvent.change(input, { target: { value: '外观' } });
		await screen.findByText('通用');

		fireEvent.keyDown(input, { key: 'Escape' });

		expect(input).toHaveValue('');
		expect(screen.queryByText('通用')).toBeNull();
		expect(onNavigate).not.toHaveBeenCalled();
	});

	it('防抖只保留最后一次输入的结果', async () => {
		const { input } = renderSearch();
		fireEvent.change(input, { target: { value: '外观' } });
		fireEvent.change(input, { target: { value: '语言服务器' } });

		expect(await screen.findByText('工具')).toBeInTheDocument();
		expect(screen.queryByText('通用')).toBeNull();
	});

	it('连续输入不产生重复结果分组', async () => {
		const { input } = renderSearch();
		fireEvent.change(input, { target: { value: '语言服务器' } });
		await screen.findByText('工具');

		const groups = screen.getAllByRole('group');
		const labels = groups.map((group) => group.getAttribute('aria-label'));
		expect(new Set(labels).size).toBe(labels.length);
		expect(groups).toHaveLength(1);
	});
});
