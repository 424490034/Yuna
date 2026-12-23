/** AsyncJobOutputTerminal — 后台任务输出尾只读终端（xterm 解析 ANSI，禁止输入）。 */

import '@xterm/xterm/css/xterm.css';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { TerminalRenderTheme } from '../terminalShared/terminalXtermFactory';
import { loadTerminalSettings, type TerminalAppSettings } from '../editor/terminalShared/terminalSettings';
import { subscribeColorSchemeChange } from '../../utils/themeChangeBus';

/** 组件参数 */
interface Props {
	/** 输出原文（可能包含 ANSI 控制序列） */
	text: string;
	/** 无障碍标签 */
	ariaLabel?: string;
	/** 是否实时跟随（增量追加新行时自动滚到底部） */
	follow?: boolean;
}

/** 读取 CSS 主题变量（缺失时回退默认色） */
function readCssVar(name: string, fallback: string): string {
	try {
		const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
		return value || fallback;
	} catch {
		return fallback;
	}
}

/** 将 CSS 颜色转换为带透明度的 8 位十六进制（非 hex 回退固定色） */
function withAlpha(color: string, alpha: number): string {
	const hex = color.trim();
	if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
		return `${hex}${Math.round(alpha * 255)
			.toString(16)
			.padStart(2, '0')}`;
	}
	return `rgba(55, 214, 212, ${alpha})`;
}

/** 读取终端主题色（背景 / 前景 / 光标 / 选区） */
function readTerminalTheme(): TerminalRenderTheme {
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

/** 将主题写入 xterm 配置（只读终端只用基础色） */
function applyTheme(term: XTerm, theme: TerminalRenderTheme): void {
	term.options.theme = {
		background: theme.background,
		foreground: theme.foreground,
		cursor: theme.cursor,
		cursorAccent: theme.background,
		selectionBackground: theme.selectionBackground,
		black: theme.black,
		brightBlack: theme.brightBlack,
	};
}

/** 取终端字体子集（与编辑器终端设置一致） */
function pickFontSettings(settings: TerminalAppSettings) {
	return {
		fontFamily: settings.fontFamily,
		fontSize: settings.fontSize,
		fontWeight: settings.fontWeight,
		fontWeightBold: settings.fontWeightBold,
		lineHeight: settings.lineHeight,
	};
}

/** 后台任务输出只读终端：挂载 xterm、跟随主题与设置、增量写入输出 */
export function AsyncJobOutputTerminal({ text, ariaLabel, follow = true }: Props) {
	/** xterm 挂载容器 */
	const containerRef = useRef<HTMLDivElement | null>(null);
	/** xterm 实例 */
	const termRef = useRef<XTerm | null>(null);
	/** 已写入的上一份文本（用于增量追加） */
	const writtenRef = useRef('');
	/** 实时跟随开关的最新值（供写入回调读取，避免重复订阅） */
	const followRef = useRef(follow);
	followRef.current = follow;

	// 挂载：创建只读 xterm、适配容器尺寸、跟随全局配色变化
	useLayoutEffect(() => {
		const container = containerRef.current;
		if (!container) {
			return undefined;
		}
		const settings = loadTerminalSettings();
		const font = pickFontSettings(settings);
		const term = new XTerm({
			disableStdin: true,
			convertEol: true,
			cursorBlink: false,
			cursorStyle: 'bar',
			scrollback: 2000,
			allowProposedApi: true,
			theme: readTerminalTheme(),
			...font,
		});
		const fit = new FitAddon();
		term.loadAddon(fit);
		term.open(container);
		termRef.current = term;

		/** 自适应容器尺寸（容器隐藏时跳过，避免 0 尺寸异常） */
		const resize = () => {
			if (container.clientWidth <= 0 || container.clientHeight <= 0) {
				return;
			}
			try {
				fit.fit();
			} catch {
				/* 容器尚未布局时忽略 */
			}
		};
		resize();
		const observer = new ResizeObserver(resize);
		observer.observe(container);

		/** 主题变化时同步 xterm 配色（共享主题观察器） */
		const unsubscribeScheme = subscribeColorSchemeChange(() => {
			applyTheme(term, readTerminalTheme());
		});

		return () => {
			observer.disconnect();
			unsubscribeScheme();
			term.dispose();
			termRef.current = null;
			writtenRef.current = '';
		};
	}, []);

	// 文本更新：前缀增量追加，否则整段重置后重写（尾部截断会改动前缀）
	useEffect(() => {
		const term = termRef.current;
		if (!term) {
			return;
		}
		const previous = writtenRef.current;
		if (previous.length > 0 && text.startsWith(previous)) {
			// 增量追加：跟随开启时滚到底部，否则保持用户当前位置
			term.write(text.slice(previous.length), () => {
				if (followRef.current) {
					term.scrollToBottom();
				}
			});
		} else {
			term.reset();
			term.write(text, () => {
				if (followRef.current) {
					term.scrollToBottom();
				}
			});
		}
		writtenRef.current = text;
	}, [text]);

	// 重新打开跟随时立即滚到底部（用户切回实时跟随）
	useEffect(() => {
		if (follow) {
			termRef.current?.scrollToBottom();
		}
	}, [follow]);

	return (
		<div
			ref={containerRef}
			className="ref-async-job-widget-terminal"
			role="log"
			aria-label={ariaLabel}
			aria-readonly="true"
		/>
	);
}

export default AsyncJobOutputTerminal;
