/**
 * EditorSettingsPanel.test — 编辑器设置面板开关与下拉框的可见行为契约测试。
 * 覆盖：开关渲染为带轨道与滑块的可视控件（此前使用了无样式类名导致「无法点击」观感）、
 * 点击开关翻转开关态并回传变更、脏枚举值归一后下拉框有可选项。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { EditorSettingsPanel, defaultEditorSettings } from '../../../../../../../agent-chat/src/components/editor/EditorSettingsPanel';

/** 渲染面板（包 I18nProvider 提供可见文案） */
function renderPanel(
	value = defaultEditorSettings(),
	onChange = jest.fn()
): { onChange: jest.Mock } {
	render(
		<I18nProvider>
			<EditorSettingsPanel value={value} onChange={onChange} />
		</I18nProvider>
	);
	return { onChange };
}

/** 取指定标题所在卡片内的开关按钮 */
function switchInCard(title: string): HTMLElement {
	const cardTitle = screen.getByText(title);
	const card = cardTitle.closest('.ref-settings-agent-card');
	expect(card).not.toBeNull();
	const toggle = card?.querySelector('button[role="switch"]');
	expect(toggle).not.toBeNull();
	return toggle as HTMLElement;
}

/** 取最近一次面板回传的设置快照中的开关态 */
function lastPatchedToggleValue(mock: jest.Mock): boolean {
	const calls = mock.mock.calls;
	return (calls[calls.length - 1][0] as { stickyScroll: boolean }).stickyScroll;
}

describe('EditorSettingsPanel — 开关渲染', () => {
	it('每个开关都渲染为带轨道与滑块的可视控件（而非无样式的裸按钮）', () => {
		renderPanel();
		const toggle = switchInCard('脏标签高亮');
		expect(toggle).toHaveClass('ref-settings-toggle');
		// info 滑块是开关的可见组成部分：缺失即退化为不可辨识的裸按钮
		expect(toggle.querySelector('.ref-settings-toggle-knob')).not.toBeNull();
	});

	it('关闭态的开关不带 is-on，开启态带 is-on', () => {
		const value = { ...defaultEditorSettings(), highlightModifiedTabs: true };
		renderPanel(value);
		expect(switchInCard('脏标签高亮')).toHaveClass('is-on');
	});

	it('点击开关翻转开关态并回传变更', () => {
		const { onChange } = renderPanel();
		fireEvent.click(switchInCard('脏标签高亮'));
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange.mock.calls[0][0].highlightModifiedTabs).toBe(true);
	});

	it('编辑器分组区的其余开关同样具备可视控件结构', () => {
		renderPanel();
		for (const title of ['预览态编辑器', '恢复视图状态', '自动移除空分组']) {
			const toggle = switchInCard(title);
			expect(toggle).toHaveClass('ref-settings-toggle');
			expect(toggle.querySelector('.ref-settings-toggle-knob')).not.toBeNull();
		}
	});

	it('所有开关均使用样式表中已定义的类（防止新增自定义类名遗漏样式定义）', () => {
		renderPanel();
		const toggles = document.querySelectorAll('button[role="switch"]');
		expect(toggles.length).toBeGreaterThan(0);
		for (const toggle of toggles) {
			const cls = toggle.getAttribute('class') ?? '';
			// info 自造类名若无对应样式规则，按钮会退化为无样式的裸元素（点了无反馈）
			expect(cls).toContain('ref-settings-toggle');
			expect(cls).not.toContain('ref-settings-agent-toggle');
		}
	});
});

describe('EditorSettingsPanel — 脏枚举值', () => {
	it('wordWrap 为历史布尔脏值时，归一后的下拉框有可选项而非空白', () => {
		const value = { ...defaultEditorSettings(), wordWrap: true } as never;
		renderPanel(value);
		// info 归一后应命中 off/on/wordWrapColumn/bounded 之一（选项文案走 i18n，默认 zh 显示「开启」）
		const trigger = screen.getByLabelText('自动换行');
		expect(trigger).toHaveTextContent('开启');
	});
});

describe('EditorSettingsPanel — 增量命名', () => {
	it('资源管理器分组渲染增量命名下拉，默认 simple 且可切换到 smart', () => {
		const { onChange } = renderPanel();
		const trigger = screen.getByLabelText('重名增量命名');
		expect(trigger).toHaveTextContent('简单（副本）');
		fireEvent.click(trigger);
		fireEvent.click(screen.getByRole('option', { name: '智能递增' }));
		expect(onChange.mock.calls[0][0].explorerIncrementalNaming).toBe('smart');
	});
});

describe('EditorSettingsPanel — 粘性滚动', () => {
	it('显示区卡片渲染粘性滚动开关，点击翻转并回传变更', () => {
		const { onChange } = renderPanel();
		const toggle = switchInCard('粘性滚动');
		expect(toggle).toHaveClass('ref-settings-toggle');
		expect(toggle).not.toHaveClass('is-on');
		fireEvent.click(toggle);
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange.mock.calls[0][0].stickyScroll).toBe(true);
	});

	it('开启态带 is-on，关闭点击回传 false', () => {
		const onChange = jest.fn();
		renderPanel({ ...defaultEditorSettings(), stickyScroll: true }, onChange);
		const toggle = switchInCard('粘性滚动');
		expect(toggle).toHaveClass('is-on');
		fireEvent.click(toggle);
		expect(lastPatchedToggleValue(onChange)).toBe(false);
	});

	it('粘性滚动层数输入：合法值透传，越界输入被忽略（不回传变更）', () => {
		const { onChange } = renderPanel({ ...defaultEditorSettings(), stickyScroll: true });
		const input = screen.getByLabelText('粘性滚动层数') as HTMLInputElement;
		expect(input.value).toBe('5');
		fireEvent.change(input, { target: { value: '8' } });
		expect(onChange.mock.calls[0][0].stickyScrollMaxLineCount).toBe(8);
		fireEvent.change(input, { target: { value: '21' } });
		expect(onChange).toHaveBeenCalledTimes(1);
	});
});
