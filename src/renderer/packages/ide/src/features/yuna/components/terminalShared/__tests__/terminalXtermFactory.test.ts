/**
 * terminalXtermFactory 测试 — 渲染层工厂/addon 装配
 *
 * 覆盖：applyTerminalOptions 全字段写入与缩放 / applyTerminalTheme 主题写入 /
 * createTerminalInstance addon 装配（WebGL/Unicode11/WebLinks/Progress）/
 * openLink 缺省时不装配 WebLinks / dispose 释放链路
 */

import {
	applyTerminalOptions,
	applyTerminalTheme,
	createTerminalInstance,
	type TerminalRenderSettings,
	type TerminalRenderTheme,
} from '../../../../../../../agent-chat/src/components/terminalShared/terminalXtermFactory';

// 模拟 xterm 与 addon 模块，规避真实 WebGL/渲染依赖
jest.mock('@xterm/xterm', () => ({
	Terminal: jest.fn().mockImplementation(() => ({
		options: {},
		loadAddon: jest.fn(),
		unicode: { activeVersion: '' },
		open: jest.fn(),
		dispose: jest.fn(),
	})),
}));

jest.mock('@xterm/addon-fit', () => ({
	FitAddon: jest.fn().mockImplementation(() => ({ fit: jest.fn() })),
}));

jest.mock('@xterm/addon-search', () => ({
	SearchAddon: jest.fn().mockImplementation(() => ({ findNext: jest.fn() })),
}));

jest.mock('@xterm/addon-webgl', () => ({
	WebglAddon: jest.fn().mockImplementation(() => ({ onContextLoss: jest.fn() })),
}));

jest.mock('@xterm/addon-unicode11', () => ({
	Unicode11Addon: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('@xterm/addon-web-links', () => ({
	WebLinksAddon: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('@xterm/addon-progress', () => ({
	ProgressAddon: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('@xterm/addon-serialize', () => ({
	SerializeAddon: jest.fn().mockImplementation(() => ({ serialize: jest.fn(() => '') })),
}));

const settings: TerminalRenderSettings = {
	fontFamily: 'monospace',
	fontSize: 13,
	fontWeight: 400,
	fontWeightBold: 700,
	lineHeight: 1.25,
	cursorBlink: true,
	cursorStyle: 'bar',
	scrollback: 4000,
	minimumContrastRatio: 1,
	drawBoldTextInBrightColors: true,
	scrollOnInput: true,
	wordSeparator: '()[]',
	bracketedPaste: true,
};

const theme: TerminalRenderTheme = {
	background: '#11171c',
	foreground: '#f3f7f8',
	cursor: '#37d6d4',
	selectionBackground: '#37d6d455',
	black: '#11171c',
	brightBlack: '#657582',
};

describe('applyTerminalOptions', () => {
	it('写入全部渲染字段并按 fontScale 缩放字号', () => {
		const term = { options: {} } as never;
		applyTerminalOptions(term, settings, 1.1);
		const options = (term as { options: Record<string, unknown> }).options;
		expect(options.fontFamily).toBe('monospace');
		expect(options.fontSize).toBeCloseTo(14.3);
		expect(options.fontWeight).toBe(400);
		expect(options.fontWeightBold).toBe(700);
		expect(options.lineHeight).toBe(1.25);
		expect(options.cursorBlink).toBe(true);
		expect(options.cursorStyle).toBe('bar');
		expect(options.scrollback).toBe(4000);
		expect(options.minimumContrastRatio).toBe(1);
		expect(options.drawBoldTextInBrightColors).toBe(true);
		expect(options.scrollOnUserInput).toBe(true);
		expect(options.wordSeparator).toBe('()[]');
		expect(options.ignoreBracketedPasteMode).toBe(false);
	});
});

describe('applyTerminalTheme', () => {
	it('写入主题字段并填充 cursorAccent', () => {
		const term = { options: {} } as never;
		applyTerminalTheme(term, theme);
		const options = (term as { options: Record<string, unknown> }).options;
		expect(options.theme).toEqual({
			background: theme.background,
			foreground: theme.foreground,
			cursor: theme.cursor,
			cursorAccent: theme.background,
			selectionBackground: theme.selectionBackground,
			black: theme.black,
			brightBlack: theme.brightBlack,
		});
	});
});

describe('createTerminalInstance', () => {
	it('装配全部渲染 addon 并挂载容器、切换 Unicode11', () => {
		const container = document.createElement('div');
		const openLink = jest.fn();
		const instance = createTerminalInstance({ container, settings, theme, openLink });
		expect(instance.term.unicode.activeVersion).toBe('11');
		expect(instance.term.open).toHaveBeenCalledWith(container);
		// fit + search + webgl + unicode11 + weblinks + progress + serialize
		expect(instance.term.loadAddon).toHaveBeenCalledTimes(7);
		expect(instance.term.loadAddon).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({ fit: expect.any(Function) }),
		);
		expect(instance.term.loadAddon).toHaveBeenNthCalledWith(
			7,
			expect.objectContaining({ serialize: expect.any(Function) }),
		);
	});

	it('openLink 缺省时不装配 WebLinks addon', () => {
		const container = document.createElement('div');
		const instance = createTerminalInstance({ container, settings, theme });
		expect(instance.term.loadAddon).toHaveBeenCalledTimes(6);
	});

	it('dispose 释放 xterm 实例', () => {
		const container = document.createElement('div');
		const instance = createTerminalInstance({ container, settings, theme });
		instance.dispose();
		expect(instance.term.dispose).toHaveBeenCalled();
	});
});
