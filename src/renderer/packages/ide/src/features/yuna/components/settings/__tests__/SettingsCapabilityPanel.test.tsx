/**
 * SettingsCapabilityPanel.test — 通用面板能力分组契约测试
 *
 * 覆盖：外部调用分组（标题 + 说明）/ 浏览器引擎两档单选卡 / 旧电脑操作开关卡已下线
 *      变更回调载荷 / 单选组键盘契约（方向键移动选中项 + roving tabindex）
 *      面板说明文字与提示语的对比度守卫
 */
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { messagesZhCN } from '../../../../../../../agent-chat/src/i18n/messages.zh-CN';
import { messagesEn } from '../../../../../../../agent-chat/src/i18n/messages.en';
import { SettingsCapabilityPanel } from '../SettingsCapabilityPanel';
import type { CapabilitySettings } from '../../../../../../../agent-chat/src/vendor/shared/ide/capabilitySettings';
import {
	collectRuleBodies,
	contrastRatio,
	readBaseRuleBody,
	readStyle,
	readToken,
} from '../testUtils/capabilityStyleGuard';

/** 默认能力设置 */
const DEFAULT_VALUE: CapabilitySettings = { browserEngine: 'builtin', externalBrowserMode: 'auto', relayBrowser: 'auto', useDedicatedProfile: false };

/** 渲染面板（包 i18n Provider） */
function renderPanel(
	value: CapabilitySettings = DEFAULT_VALUE,
	onChange: (next: CapabilitySettings) => void = () => undefined,
) {
	return render(
		<I18nProvider>
			<SettingsCapabilityPanel value={value} onChange={onChange} />
		</I18nProvider>,
	);
}

/** 受控宿主：把能力设置托管在组件 state，模拟设置页的受控写入 */
function ControlledPanel({ initial }: { initial: CapabilitySettings }) {
	const [value, setValue] = React.useState<CapabilitySettings>(initial);
	return <SettingsCapabilityPanel value={value} onChange={setValue} />;
}

/** 渲染受控宿主（包 i18n Provider） */
function renderControlled(initial: CapabilitySettings = DEFAULT_VALUE) {
	return render(
		<I18nProvider>
			<ControlledPanel initial={initial} />
		</I18nProvider>,
	);
}

/** 断言某个引擎档位的选中态 */
function expectEngineChecked(name: RegExp, checked: boolean): void {
	expect(screen.getByRole('radio', { name })).toHaveAttribute('aria-checked', String(checked));
}

/** 断言某个引擎档位的 Tab 停靠点 */
function expectEngineTabStop(name: RegExp, tabIndex: number): void {
	expect(screen.getByRole('radio', { name })).toHaveAttribute('tabindex', String(tabIndex));
}

describe('SettingsCapabilityPanel', () => {
	it('渲染浏览器引擎两档选择', () => {
		renderPanel();
		expect(screen.getByRole('radiogroup', { name: /浏览器引擎/ })).toBeInTheDocument();
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toBeInTheDocument();
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toBeInTheDocument();
	});

	it('旧电脑操作开关已下线，不再渲染电脑操作卡片', () => {
		renderPanel();
		expect(screen.queryByRole('switch', { name: /电脑操作/ })).not.toBeInTheDocument();
		expect(screen.queryByText(/电脑操作/)).not.toBeInTheDocument();
	});

	it('切换引擎时回调新模式', () => {
		const onChange = jest.fn();
		renderPanel(DEFAULT_VALUE, onChange);
		fireEvent.click(screen.getByRole('radio', { name: /外置浏览器/ }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ browserEngine: 'external' }),
		);
	});

	it('切换浏览器引擎不夹带旧电脑操作字段', () => {
		const onChange = jest.fn();
		renderPanel(DEFAULT_VALUE, onChange);
		fireEvent.click(screen.getByRole('radio', { name: /外置浏览器/ }));
		const next = onChange.mock.calls[0]?.[0] as Record<string, unknown>;
		expect(next.browserEngine).toBe('external');
		expect(Object.prototype.hasOwnProperty.call(next, 'computerEnabled')).toBe(false);
	});

	it('当前引擎档位标记为选中', () => {
		renderPanel({ browserEngine: 'external', externalBrowserMode: 'auto', relayBrowser: 'auto', useDedicatedProfile: false });
		expectEngineChecked(/外置浏览器/, true);
		expectEngineChecked(/内置浏览器/, false);
		expect(screen.queryByRole('switch', { name: /电脑操作/ })).not.toBeInTheDocument();
	});
});

describe('SettingsCapabilityPanel 单选组键盘契约', () => {
	it('方向键在单选组内移动选中项', () => {
		renderControlled();
		const group = screen.getByRole('radiogroup', { name: /浏览器引擎/ });
		fireEvent.keyDown(group, { key: 'ArrowRight' });
		expectEngineChecked(/外置浏览器/, true);
		fireEvent.keyDown(group, { key: 'ArrowLeft' });
		expectEngineChecked(/内置浏览器/, true);
	});

	it('上下方向键同样可移动选中项', () => {
		renderControlled();
		const group = screen.getByRole('radiogroup', { name: /浏览器引擎/ });
		fireEvent.keyDown(group, { key: 'ArrowDown' });
		expectEngineChecked(/外置浏览器/, true);
		fireEvent.keyDown(group, { key: 'ArrowUp' });
		expectEngineChecked(/内置浏览器/, true);
	});

	it('方向键事件阻止默认滚动行为', () => {
		renderControlled();
		const group = screen.getByRole('radiogroup', { name: /浏览器引擎/ });
		const event = createEvent.keyDown(group, { key: 'ArrowRight' });
		fireEvent(group, event);
		expect(event.defaultPrevented).toBe(true);
	});

	it('单选组只保留一个 Tab 停靠点（roving tabindex）', () => {
		renderPanel();
		expectEngineTabStop(/内置浏览器/, 0);
		expectEngineTabStop(/外置浏览器/, -1);
	});

	it('方向键切换后 Tab 停靠点跟随选中项', () => {
		renderControlled();
		const group = screen.getByRole('radiogroup', { name: /浏览器引擎/ });
		fireEvent.keyDown(group, { key: 'ArrowRight' });
		expectEngineTabStop(/外置浏览器/, 0);
		expectEngineTabStop(/内置浏览器/, -1);
	});
});

describe('SettingsCapabilityPanel 外部调用分组', () => {
	it('渲染外部调用分组标题与说明', () => {
		renderPanel();
		expect(screen.getByRole('heading', { name: '外部调用' })).toBeInTheDocument();
		expect(screen.getByText(/这些能力让智能体跳出 IDE/)).toBeInTheDocument();
	});

	it('浏览器引擎以单选卡片形式呈现两个档位', () => {
		renderPanel();
		expect(screen.getByRole('radiogroup', { name: /浏览器引擎/ })).toBeInTheDocument();
		expect(screen.getAllByRole('radio')).toHaveLength(2);
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toBeInTheDocument();
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toBeInTheDocument();
	});

	it('不再以开关卡片形式呈现旧电脑操作', () => {
		renderPanel();
		expect(screen.queryByRole('switch', { name: /电脑操作/ })).not.toBeInTheDocument();
		expect(
			screen.queryByText('电脑操作', { selector: '.ref-settings-capability-card-title' }),
		).not.toBeInTheDocument();
	});

	it('选中档位的卡片带选中态标记', () => {
		renderPanel({ browserEngine: 'external', externalBrowserMode: 'auto', relayBrowser: 'auto', useDedicatedProfile: false });
		expect(screen.getByRole('radio', { name: /外置浏览器/ }).className).toContain(
			'is-selected',
		);
		expect(screen.getByRole('radio', { name: /内置浏览器/ }).className).not.toContain(
			'is-selected',
		);
	});

	it('浏览器卡片选中态只随浏览器引擎切换', () => {
		renderPanel({ browserEngine: 'external', externalBrowserMode: 'auto', relayBrowser: 'auto', useDedicatedProfile: false });
		const selectedCards = screen
			.getAllByRole('radio')
			.filter((radio) => radio.className.includes('is-selected'));
		expect(selectedCards).toHaveLength(1);
		expect(selectedCards[0]?.textContent).toContain('外置浏览器');
	});

	it('外部调用分组文案在中英文案表齐备（浏览器引擎分组使用的全部 9 个 key）', () => {
		const keys = [
			'settings.general.externalCalls',
			'settings.general.externalCallsDesc',
			'settings.general.externalCallsBrowser',
			'settings.general.browserEngine',
			'settings.general.browserEngineBuiltin',
			'settings.general.browserEngineBuiltinDesc',
			'settings.general.browserEngineExternal',
			'settings.general.browserEngineExternalDesc',
			'settings.general.browserEngineHint',
		];
		expect(keys).toHaveLength(9);
		for (const key of keys) {
			expect(messagesZhCN[key]).toBeTruthy();
			expect(messagesEn[key]).toBeTruthy();
		}
	});

	it('能力卡图标为内联 SVG（不以 <img> 引用位图，stroke 随主题令牌着色）', () => {
		const { container } = renderPanel();
		expect(container.querySelectorAll('img')).toHaveLength(0);
		// 分组图标 + 两档单选卡 = 3 个内联 SVG
		expect(container.querySelectorAll('svg').length).toBeGreaterThanOrEqual(3);
	});
});

describe('通用面板说明文字对比度', () => {
	it('说明文字与提示语不再使用 --void-fg-3，改用达标的次级前景色令牌', () => {
		const css = readStyle('index.css');
		const descBodies = collectRuleBodies(css, 'ref-settings-segment-desc');
		const hintBodies = collectRuleBodies(css, 'ref-settings-field-hint');
		expect(descBodies.length).toBeGreaterThan(0);
		expect(hintBodies.length).toBeGreaterThan(0);
		for (const body of [...descBodies, ...hintBodies]) {
			expect(body).not.toContain('--void-fg-3');
		}
		expect(descBodies[0]).toContain('var(--void-fg-2)');
		// 提示语基础色按精确类名校验：组合选择器规则（分组提亮覆写）不是基础色来源
		expect(readBaseRuleBody(css, 'ref-settings-field-hint')).toContain('var(--void-fg-2)');
	});

	it('卡片描述文字沿用提亮后的次级前景色令牌（fg-1）', () => {
		const css = readStyle('index.css');
		const descBodies = collectRuleBodies(css, 'ref-settings-capability-card-desc');
		expect(descBodies.length).toBeGreaterThan(0);
		for (const body of descBodies) {
			expect(body).not.toContain('--void-fg-3');
		}
		expect(descBodies[0]).toContain('var(--void-fg-1)');
	});

	it('分组内提示语提亮至次级前景色（fg-1），修复暗色主题低对比度', () => {
		const css = readStyle('index.css');
		const overrideBodies = collectRuleBodies(
			css,
			'ref-settings-capability-group .ref-settings-field-hint'.replace(/\s+/g, '\\s+'),
		);
		// collectRuleBodies 按类名匹配，这里直接断言组合选择器规则存在且提亮
		expect(overrideBodies.length).toBeGreaterThan(0);
		for (const body of overrideBodies) {
			expect(body).toContain('var(--void-fg-1)');
			expect(body).not.toContain('--void-fg-3');
		}
	});

	it('浏览器引擎整卡承载交互：卡片即 radio 按钮', () => {
		renderPanel();
		const radioEl = screen.getByRole('radio', { name: /内置浏览器/ });
		expect(radioEl.tagName).toBe('BUTTON');
		expect(radioEl.className).toContain('ref-settings-capability-card');
	});

	it('整卡点击区域切换引擎状态', () => {
		const onChange = jest.fn();
		renderPanel(DEFAULT_VALUE, onChange);
		fireEvent.click(screen.getByText('内置浏览器', { selector: '.ref-settings-capability-card-title' }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ browserEngine: 'builtin' }),
		);
	});

	it('分组整体套卡片外壳（与网络代理卡片同构的边框 / 圆角 / 底色）', () => {
		const css = readStyle('index.css');
		const groupBodies = collectRuleBodies(css, 'ref-settings-capability-group');
		const body = groupBodies.find((item) => item.includes('border'));
		expect(body).toBeTruthy();
		expect(body).toContain('border: 1px solid');
		expect(body).toContain('border-radius');
		expect(body).toContain('background');
	});

	it('单选卡与开关卡 hover 交互一致（均高亮强调色边框）', () => {
		const css = readStyle('index.css');
		const radioHover = collectRuleBodies(css, 'ref-settings-capability-card\\:is\\(button\\):hover');
		const toggleHover = collectRuleBodies(css, 'ref-settings-capability-card--toggle:hover');
		expect(radioHover.length).toBeGreaterThan(0);
		expect(toggleHover.length).toBeGreaterThan(0);
		expect(radioHover[0]).toContain('var(--void-accent)');
		expect(toggleHover[0]).toContain('var(--void-accent)');
	});

	it('次级前景色令牌在深/浅主题下对面板底色的对比度均达 WCAG AA（≥4.5:1）', () => {
		const css = readStyle('index.css');
		const themes = [
			{ label: '普通暗色', selector: ":root[data-color-scheme='dark']" },
			{ label: '普通亮色', selector: ":root[data-color-scheme='light']" },
		];
		for (const theme of themes) {
			const fg = readToken(css, theme.selector, '--void-fg-2');
			const bg = readToken(css, theme.selector, '--void-bg-0');
			expect(fg).not.toBe('');
			expect(bg).not.toBe('');
			expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
		}
	});
});
