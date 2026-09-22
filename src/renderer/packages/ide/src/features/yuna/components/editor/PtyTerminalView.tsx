import { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import {
	applyTerminalOptions,
	applyTerminalTheme,
	createTerminalInstance,
	type TerminalRenderTheme,
} from '../terminalShared/terminalXtermFactory';
import { openTerminalLinkInBuiltinBrowser } from '../terminalShared/openTerminalLink';
import { useI18n } from '../../i18n';
import { dispatchTerminalHotkey } from './terminalShared/terminalHotkeyDispatch';
import { installXtermHotkeyRouting } from './terminalShared/terminalHotkeyXtermInstall';
import { showTerminalCopiedNotice } from './terminalShared/terminalNoticeToast';
import {
	loadTerminalSettings,
	mergeResolvedTerminalHotkeysMap,
	subscribeTerminalSettings,
	type TerminalAppSettings,
} from './terminalShared/terminalSettings';
import {
	isTerminalAlternateScreen,
	prepareTerminalPasteText,
} from './terminalShared/terminalRuntime';

// 主题色类型已中立化到 terminalShared 渲染层，此处仅做别名保持调用点不变
type XTermThemeColors = TerminalRenderTheme;

export type PtyTerminalViewProps = {
	sessionId: string;
	/** 多标签时仅当前标签参与 fit / pty resize */
	active: boolean;
	compactChrome?: boolean;
	/** shell 退出时（pty 已由主进程关闭） */
	onSessionExit?: () => void;
};

/**
 * 与主进程 node-pty 会话绑定的 xterm；输入直接进伪终端（VS Code 式交互 shell）。
 * 快捷键由 terminalSettings.hotkeys 配置。
 */
export function PtyTerminalView({ sessionId, active, compactChrome, onSessionExit }: PtyTerminalViewProps) {
	const { t } = useI18n();
	const containerRef = useRef<HTMLDivElement>(null);
	const termRef = useRef<XTerm | null>(null);
	const fitRef = useRef<FitAddon | null>(null);
	const activeRef = useRef(active);
	const onExitRef = useRef(onSessionExit);
	const settingsRef = useRef<TerminalAppSettings>(loadTerminalSettings());
	const zoomLevelRef = useRef(0);
	const searchAddonRef = useRef<SearchAddon | null>(null);
	const findInputRef = useRef<HTMLInputElement | null>(null);
	const [settings, setSettings] = useState<TerminalAppSettings>(() => loadTerminalSettings());
	const [themeColors, setThemeColors] = useState<XTermThemeColors>(() => readPtyThemeColors());
	const [searchUi, setSearchUi] = useState<{ open: boolean; query: string }>({ open: false, query: '' });
	activeRef.current = active;
	onExitRef.current = onSessionExit;
	settingsRef.current = settings;

	useEffect(() => {
		return subscribeTerminalSettings(() => {
			setSettings(loadTerminalSettings());
		});
	}, []);

	useEffect(() => {
		const observer = new MutationObserver(() => {
			setThemeColors(readPtyThemeColors());
		});
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-scheme'] });
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		const shell = window.yunaShell;
		const el = containerRef.current;
		if (!shell?.subscribeTerminalSessionData || !el) {
			return;
		}
		const current = settingsRef.current;
		// 统一渲染层装配（与全能终端共用终端渲染工厂）：补齐 WebGL/Unicode11/WebLinks/Progress，
		// 修复此前缺 WebGL 导致 TUI 边框竖线断裂、缺 Unicode11 导致 CJK/emoji 宽字符错位的展示问题
		const instance = createTerminalInstance({
			container: el,
			settings: current,
			theme: themeColors,
			// 链接点击在 yuna 内置浏览器打开，失败回退外部窗口
			openLink: (uri) => {
				void openTerminalLinkInBuiltinBrowser(uri);
			},
		});
		const term = instance.term;
		const fit = instance.fit;
		termRef.current = term;
		fitRef.current = fit;

		const confirmMultilinePaste = async (preview: string) =>
			window.confirm(`${t('app.universalTerminalPasteMultipleLines')}\n\n${preview.slice(0, 1000)}`);

		const pasteText = async (text: string): Promise<boolean> => {
			const next = await prepareTerminalPasteText(
				text,
				settingsRef.current,
				isTerminalAlternateScreen(term),
				confirmMultilinePaste
			);
			if (!next) {
				return false;
			}
			term.paste(next);
			return true;
		};

		const pasteFromClipboard = async (): Promise<boolean> => {
			try {
				const raw = await shell.invoke('clipboard:readText');
				const text = typeof raw === 'string' ? raw : '';
				if (!text) {
					return false;
				}
				return pasteText(text);
			} catch {
				return false;
			}
		};

		const copySelection = async (): Promise<boolean> => {
			const selection = term.getSelection();
			if (!selection) {
				return false;
			}
			try {
				await shell.invoke('clipboard:writeText', selection);
				return true;
			} catch {
				return false;
			}
		};

		const propagateResize = () => {
			if (!activeRef.current || !fitRef.current || !containerRef.current) {
				return;
			}
			try {
				fitRef.current.fit();
				const dims = fitRef.current.proposeDimensions();
				if (dims) {
					void shell.invoke('term:sessionResize', sessionId, dims.cols, dims.rows);
				}
			} catch {
				/* ignore */
			}
		};

		const applyZoomFontSize = () => {
			const base = settingsRef.current.fontSize;
			const scale = Math.pow(1.1, zoomLevelRef.current);
			term.options.fontSize = base * scale;
			try {
				term.refresh(0, term.rows - 1);
			} catch {
				/* ignore */
			}
			propagateResize();
		};

		// 搜索 addon 由渲染层工厂统一装配，此处仅取引用（避免重复加载）
		const searchAddon = instance.searchAddon;
		searchAddonRef.current = searchAddon;

		const disposeHotkeys = installXtermHotkeyRouting(
			term,
			() => mergeResolvedTerminalHotkeysMap(settingsRef.current),
			(hotkeyId) => {
				void dispatchTerminalHotkey(hotkeyId, {
					term,
					write: async (data) => {
						await shell.invoke('term:sessionWrite', sessionId, data);
					},
					copySelection,
					pasteFromClipboard,
					selectAll: () => term.selectAll(),
					clear: () => term.clear(),
					getCwd: () => '',
					writeClipboardText: async (text) => {
						await shell.invoke('clipboard:writeText', text);
					},
					showCopiedNotice: () => showTerminalCopiedNotice(t('app.universalTerminalToast.copied')),
					zoom: {
						levelRef: zoomLevelRef,
						applyFontSize: () => applyZoomFontSize(),
					},
					search: {
						addon: searchAddon,
						open: () => {
							const selected = term.getSelection().trim();
							setSearchUi({ open: true, query: selected });
						},
					},
				});
			}
		);

		let cancelled = false;
		let seenSeq = 0;
		void shell
			.invoke('term:sessionSubscribe', sessionId)
			.then((raw) => {
				const sub = raw as { ok?: boolean; slice?: { content?: string; seq?: number; alive?: boolean } };
				if (cancelled || !sub.ok || !sub.slice) {
					return;
				}
				seenSeq = typeof sub.slice.seq === 'number' ? sub.slice.seq : 0;
				if (sub.slice.content) {
					term.write(sub.slice.content);
				}
				if (sub.slice.alive === false) {
					onExitRef.current?.();
				}
			})
			.catch(() => {
				/* ignore */
			});

		const unsubData = shell.subscribeTerminalSessionData((id, data, seq) => {
			if (id !== sessionId) {
				return;
			}
			if (seq && seq <= seenSeq) {
				return;
			}
			seenSeq = seq || seenSeq + 1;
			term.write(data);
		});
		const unsubExit =
			shell.subscribeTerminalSessionExit?.((id) => {
				if (id === sessionId) {
					onExitRef.current?.();
				}
			}) ?? (() => {});

		const onDataDisposer = term.onData((data) => {
			void shell.invoke('term:sessionWrite', sessionId, data);
		});

		const selectionDisposer = term.onSelectionChange(() => {
			if (!settingsRef.current.copyOnSelect || !term.hasSelection()) {
				return;
			}
			const selected = term.getSelection();
			if (selected) {
				void shell.invoke('clipboard:writeText', selected).catch(() => {
					/* ignore */
				});
			}
		});

		const bellDisposer = term.onBell(() => {
			if (settingsRef.current.bell !== 'visual') {
				return;
			}
			el.classList.add('pty-term-root--bell');
			window.setTimeout(() => el.classList.remove('pty-term-root--bell'), 160);
		});

		const onContextMenu = (event: MouseEvent) => {
			const action = settingsRef.current.rightClickAction;
			if (action === 'off') {
				return;
			}
			event.preventDefault();
			if (action === 'clipboard' && term.hasSelection()) {
				const selected = term.getSelection();
				if (selected) {
					void shell.invoke('clipboard:writeText', selected).catch(() => {
						/* ignore */
					});
				}
				return;
			}
			void shell
				.invoke('clipboard:readText')
				.then((raw) => {
					const text = typeof raw === 'string' ? raw : '';
					if (text) {
						term.paste(text);
					}
				})
				.catch(() => {
					/* ignore */
				});
		};
		el.addEventListener('contextmenu', onContextMenu);

		const ro = new ResizeObserver(() => {
			propagateResize();
		});
		ro.observe(el);

		return () => {
			disposeHotkeys();
			searchAddonRef.current = null;
			ro.disconnect();
			onDataDisposer.dispose();
			selectionDisposer.dispose();
			bellDisposer.dispose();
			el.removeEventListener('contextmenu', onContextMenu);
			cancelled = true;
			void shell.invoke('term:sessionUnsubscribe', sessionId).catch(() => {
				/* ignore */
			});
			unsubData();
			unsubExit();
			instance.dispose();
			termRef.current = null;
			fitRef.current = null;
		};
	}, [sessionId, t, themeColors]);

	useEffect(() => {
		zoomLevelRef.current = 0;
	}, [settings.fontSize]);

	useEffect(() => {
		const term = termRef.current;
		if (!term) {
			return;
		}
		// 设置变更热更新：统一走渲染层 applyTerminalOptions（含缩放）
		applyTerminalOptions(term, settings, Math.pow(1.1, zoomLevelRef.current));
		try {
			term.refresh(0, term.rows - 1);
		} catch {
			/* ignore */
		}
	}, [settings]);

	useEffect(() => {
		const term = termRef.current;
		if (!term) {
			return;
		}
		// 主题变更热更新：统一走渲染层 applyTerminalTheme
		applyTerminalTheme(term, themeColors);
		try {
			term.refresh(0, term.rows - 1);
		} catch {
			/* ignore */
		}
	}, [themeColors]);

	useEffect(() => {
		if (!active) {
			return;
		}
		const term = termRef.current;
		const fit = fitRef.current;
		const shell = window.yunaShell;
		if (!term || !fit || !shell) {
			return;
		}
		const id = requestAnimationFrame(() => {
			try {
				fit.fit();
				const dims = fit.proposeDimensions();
				if (dims) {
					void shell.invoke('term:sessionResize', sessionId, dims.cols, dims.rows);
				}
			} catch {
				/* ignore */
			}
		});
		return () => cancelAnimationFrame(id);
	}, [active, sessionId]);

	useEffect(() => {
		if (!searchUi.open || !active) {
			return;
		}
		const term = termRef.current;
		const addon = searchAddonRef.current;
		if (!term || !addon) {
			return;
		}
		const id = requestAnimationFrame(() => {
			findInputRef.current?.focus();
			findInputRef.current?.select();
			const q = searchUi.query;
			if (q) {
				addon.findNext(q, {
					caseSensitive: false,
					decorations: {
						matchOverviewRuler: '#888888',
						activeMatchColorOverviewRuler: '#ffff00',
						matchBackground: '#888888',
						activeMatchBackground: '#ffff00',
					},
				});
			}
		});
		return () => cancelAnimationFrame(id);
	}, [searchUi.open, searchUi.query, active]);

	const closeFind = useCallback(() => {
		searchAddonRef.current?.clearDecorations();
		setSearchUi({ open: false, query: '' });
		termRef.current?.focus();
	}, []);

	const onFindNext = useCallback(() => {
		const addon = searchAddonRef.current;
		if (!addon) {
			return;
		}
		const q = findInputRef.current?.value ?? searchUi.query;
		addon.findNext(q, {
			caseSensitive: false,
			decorations: {
				matchOverviewRuler: '#888888',
				activeMatchColorOverviewRuler: '#ffff00',
				matchBackground: '#888888',
				activeMatchBackground: '#ffff00',
			},
		});
	}, [searchUi.query]);

	const onFindPrevious = useCallback(() => {
		const addon = searchAddonRef.current;
		if (!addon) {
			return;
		}
		const q = findInputRef.current?.value ?? searchUi.query;
		addon.findPrevious(q, {
			caseSensitive: false,
			decorations: {
				matchOverviewRuler: '#888888',
				activeMatchColorOverviewRuler: '#ffff00',
				matchBackground: '#888888',
				activeMatchBackground: '#ffff00',
			},
		});
	}, [searchUi.query]);

	return (
		<div className={`pty-term-root${compactChrome ? ' pty-term-root--embedded' : ''}`}>
			<div className="ref-uterm-tab-term-wrap">
				{searchUi.open && active ? (
					<div className="ref-uterm-findbar" role="search">
						<input
							ref={findInputRef}
							className="ref-uterm-findbar-input"
							type="search"
							value={searchUi.query}
							placeholder={t('app.universalTerminalFind.placeholder')}
							aria-label={t('app.universalTerminalFind.placeholder')}
							onChange={(event) => setSearchUi((prev) => ({ ...prev, query: event.target.value }))}
							onKeyDown={(event) => {
								if (event.key === 'Enter') {
									event.preventDefault();
									if (event.shiftKey) {
										onFindPrevious();
									} else {
										onFindNext();
									}
								}
								if (event.key === 'Escape') {
									event.preventDefault();
									closeFind();
								}
							}}
						/>
						<button type="button" className="ref-uterm-findbar-btn" onClick={onFindPrevious}>
							{t('app.universalTerminalFind.prev')}
						</button>
						<button type="button" className="ref-uterm-findbar-btn" onClick={onFindNext}>
							{t('app.universalTerminalFind.next')}
						</button>
						<button type="button" className="ref-uterm-findbar-btn ref-uterm-findbar-btn--close" onClick={closeFind}>
							{t('app.universalTerminalFind.close')}
						</button>
					</div>
				) : null}
				<div ref={containerRef} className="xterm-viewport" />
			</div>
		</div>
	);
}

function readCssVar(name: string, fallback: string): string {
	try {
		const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
		return value || fallback;
	} catch {
		return fallback;
	}
}

function readPtyThemeColors(): XTermThemeColors {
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

function withAlpha(color: string, alpha: number): string {
	const hex = color.trim();
	if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
		return `${hex}${Math.round(alpha * 255)
			.toString(16)
			.padStart(2, '0')}`;
	}
	return `rgba(55, 214, 212, ${alpha})`;
}
