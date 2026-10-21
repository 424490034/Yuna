/**
 * SettingsCapabilityPanel.test — 通用面板能力分组契约测试
 *
 * 覆盖：浏览器引擎两档分段控件 / 电脑操作开关 / 变更回调载荷
 *      单选组键盘契约（方向键移动选中项 + roving tabindex）
 *      面板说明文字与提示语的对比度守卫
 */
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { I18nProvider } from '../../../i18n';
import { SettingsCapabilityPanel } from '../SettingsCapabilityPanel';
import type { CapabilitySettings } from '../../../../../../../../../shared/ide/capabilitySettings';

/** 默认能力设置 */
const DEFAULT_VALUE: CapabilitySettings = { browserEngine: 'builtin', computerEnabled: false };

/** 样式表目录（相对仓库根） */
const STYLE_DIR = 'src/renderer/packages/ide/src/features/yuna/styles';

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

/** 读取样式表文本 */
function readStyle(file: string): string {
	return readFileSync(join(STYLE_DIR, file), 'utf8');
}

/** 收集样式表中所有命中某类名的规则体 */
function collectRuleBodies(css: string, className: string): string[] {
	const re = new RegExp(`\\.${className}[^\\{]*\\{([^}]*)\\}`, 'g');
	const bodies: string[] = [];
	let match = re.exec(css);
	while (match) {
		bodies.push(match[1]);
		match = re.exec(css);
	}
	return bodies;
}

/** 读取某主题根块内的 token 色值 */
function readToken(css: string, rootSelector: string, token: string): string {
	const escaped = rootSelector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const block = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
	if (!block) {
		return '';
	}
	const tokenMatch = new RegExp(`${token}\\s*:\\s*(#[0-9a-fA-F]{3,8})`).exec(block[1]);
	return tokenMatch ? tokenMatch[1] : '';
}

/** 相对亮度（WCAG 2.x） */
function relativeLuminance(hex: string): number {
	const raw = hex.replace('#', '');
	const full =
		raw.length === 3
			? raw
					.split('')
					.map((c) => c + c)
					.join('')
			: raw.slice(0, 6);
	/** 单通道线性化 */
	const channel = (value: number) => {
		const s = value / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	const r = channel(parseInt(full.slice(0, 2), 16));
	const g = channel(parseInt(full.slice(2, 4), 16));
	const b = channel(parseInt(full.slice(4, 6), 16));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 对比度（WCAG 2.x） */
function contrastRatio(fg: string, bg: string): number {
	const l1 = relativeLuminance(fg);
	const l2 = relativeLuminance(bg);
	const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
	return (hi + 0.05) / (lo + 0.05);
}

describe('SettingsCapabilityPanel', () => {
	it('渲染浏览器引擎两档选择', () => {
		renderPanel();
		expect(screen.getByRole('radiogroup', { name: /浏览器引擎/ })).toBeInTheDocument();
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toBeInTheDocument();
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toBeInTheDocument();
	});

	it('渲染电脑操作开关', () => {
		renderPanel();
		expect(screen.getByRole('switch', { name: /电脑操作/ })).toBeInTheDocument();
	});

	it('切换引擎时回调新模式', () => {
		const onChange = jest.fn();
		renderPanel(DEFAULT_VALUE, onChange);
		fireEvent.click(screen.getByRole('radio', { name: /外置浏览器/ }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ browserEngine: 'external' }),
		);
	});

	it('切换电脑操作开关时回调新状态', () => {
		const onChange = jest.fn();
		renderPanel(DEFAULT_VALUE, onChange);
		fireEvent.click(screen.getByRole('switch', { name: /电脑操作/ }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ computerEnabled: true }),
		);
	});

	it('当前引擎档位标记为选中', () => {
		renderPanel({ browserEngine: 'external', computerEnabled: true });
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toHaveAttribute(
			'aria-checked',
			'true',
		);
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toHaveAttribute(
			'aria-checked',
			'false',
		);
		expect(screen.getByRole('switch', { name: /电脑操作/ })).toHaveAttribute(
			'aria-checked',
			'true',
		);
	});
});

describe('SettingsCapabilityPanel 单选组键盘契约', () => {
	it('方向键在单选组内移动选中项', () => {
		renderControlled();
		const group = screen.getByRole('radiogroup', { name: /浏览器引擎/ });
		fireEvent.keyDown(group, { key: 'ArrowRight' });
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toHaveAttribute(
			'aria-checked',
			'true',
		);
		fireEvent.keyDown(group, { key: 'ArrowLeft' });
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toHaveAttribute(
			'aria-checked',
			'true',
		);
	});

	it('上下方向键同样可移动选中项', () => {
		renderControlled();
		const group = screen.getByRole('radiogroup', { name: /浏览器引擎/ });
		fireEvent.keyDown(group, { key: 'ArrowDown' });
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toHaveAttribute(
			'aria-checked',
			'true',
		);
		fireEvent.keyDown(group, { key: 'ArrowUp' });
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toHaveAttribute(
			'aria-checked',
			'true',
		);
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
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toHaveAttribute(
			'tabindex',
			'0',
		);
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toHaveAttribute(
			'tabindex',
			'-1',
		);
	});

	it('方向键切换后 Tab 停靠点跟随选中项', () => {
		renderControlled();
		const group = screen.getByRole('radiogroup', { name: /浏览器引擎/ });
		fireEvent.keyDown(group, { key: 'ArrowRight' });
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toHaveAttribute(
			'tabindex',
			'0',
		);
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toHaveAttribute(
			'tabindex',
			'-1',
		);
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
		expect(hintBodies[0]).toContain('var(--void-fg-2)');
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
