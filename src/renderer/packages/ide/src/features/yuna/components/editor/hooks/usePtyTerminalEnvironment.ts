import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { TerminalRenderTheme } from '../../../../../../../agent-chat/src/components/terminalShared/terminalXtermFactory';
import {
	loadTerminalSettings,
	subscribeTerminalSettings,
	type TerminalAppSettings,
} from '../../../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings';
import { subscribeColorSchemeChange } from '../../../../../../../agent-chat/src/utils/themeChangeBus';

// 读取 CSS 变量值，失败回退默认色
function readCssVar(name: string, fallback: string): string {
	try {
		const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
		return value || fallback;
	} catch {
		return fallback;
	}
}

// 将 CSS 颜色转换为带透明度的 8 位十六进制，非 hex 回退固定色
function withAlpha(color: string, alpha: number): string {
	const hex = color.trim();
	if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
		return `${hex}${Math.round(alpha * 255)
			.toString(16)
			.padStart(2, '0')}`;
	}
	return `rgba(55, 214, 212, ${alpha})`;
}

// 读取终端主题色（背景 / 前景 / 光标 / 选区），跟随全局 data-color-scheme 变化
function readPtyThemeColors(): TerminalRenderTheme {
	const background = readCssVar('--void-bg-0', '#11171c');
	const foreground = readCssVar('--void-fg-0', '#f3f7f8');
	const cursor = readCssVar('--void-ring', '#37d6d4');
	return {
		background,
		foreground,
		cursor,
		selectionBackground: withAlpha(cursor, 0.33),
		black: background,
		brightBlack: readCssVar('--void-fg-3', '#657582'),
	};
}

// 环境 hook：终端设置与主题色状态，含变更订阅与 MutationObserver
export function usePtyTerminalEnvironment(): {
	settings: TerminalAppSettings;
	settingsRef: MutableRefObject<TerminalAppSettings>;
	themeColors: TerminalRenderTheme;
	themeRef: MutableRefObject<TerminalRenderTheme>;
} {
	// 终端设置状态：初始读取本地存储，变更事件触发重载
	const [settings, setSettings] = useState<TerminalAppSettings>(() => loadTerminalSettings());
	// 设置最新引用：供主 effect 闭包读取最新值
	const settingsRef = useRef<TerminalAppSettings>(settings);
	settingsRef.current = settings;
	// 主题色状态：初始从 CSS 变量读取
	const [themeColors, setThemeColors] = useState<TerminalRenderTheme>(() => readPtyThemeColors());
	// 主题快照引用：仅供创建实例时使用，热更新走独立 theme effect
	const themeRef = useRef(themeColors);
	themeRef.current = themeColors;

	// 订阅终端设置变更，变更后重新加载设置
	useEffect(() => {
		return subscribeTerminalSettings(() => {
			setSettings(loadTerminalSettings());
		});
	}, []);

	// 订阅全局 data-color-scheme 变化（共享主题观察器），同步刷新主题色
	useEffect(() => {
		return subscribeColorSchemeChange(() => {
			setThemeColors(readPtyThemeColors());
		});
	}, []);

	return { settings, settingsRef, themeColors, themeRef };
}
