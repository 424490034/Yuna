import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { SearchAddon } from '@xterm/addon-search';

// 搜索 hook 依赖：终端 / 搜索 addon 引用（引擎持有）与搜索打开回调桥接
export type PtyTerminalSearchDeps = {
	termRef: MutableRefObject<XTerm | null>;
	searchAddonRef: MutableRefObject<SearchAddon | null>;
	openSearchFromSelectionRef: MutableRefObject<(term: XTerm) => void>;
	active: boolean;
};

// 搜索 hook：搜索栏状态、输入框引用、上下匹配与打开搜索（从选区）
export function usePtyTerminalSearch(deps: PtyTerminalSearchDeps): {
	searchUi: { open: boolean; query: string };
	setSearchUi: Dispatch<SetStateAction<{ open: boolean; query: string }>>;
	findInputRef: MutableRefObject<HTMLInputElement | null>;
	closeFind: () => void;
	onFindNext: () => void;
	onFindPrevious: () => void;
} {
	const { termRef, searchAddonRef, openSearchFromSelectionRef, active } = deps;
	// 搜索栏 UI 状态：open 控制显隐，query 为当前检索词
	const [searchUi, setSearchUi] = useState<{ open: boolean; query: string }>({ open: false, query: '' });
	// 搜索输入框引用：打开时聚焦并选中
	const findInputRef = useRef<HTMLInputElement | null>(null);

	// 从当前选区打开搜索（快捷键触发），经引擎桥接引用注入避免 hooks 循环依赖
	openSearchFromSelectionRef.current = (term: XTerm) => {
		const selected = term.getSelection().trim();
		setSearchUi({ open: true, query: selected });
	};

	// 关闭搜索并清理高亮装饰，焦点归还终端
	const closeFind = useCallback(() => {
		searchAddonRef.current?.clearDecorations();
		setSearchUi({ open: false, query: '' });
		termRef.current?.focus();
	}, [searchAddonRef, termRef]);

	// 搜索框打开且处于激活标签时聚焦输入框并执行首次检索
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
	}, [searchUi.open, searchUi.query, active, termRef, searchAddonRef]);

	// 下一个匹配：优先使用输入框当前值，否则回退搜索状态关键词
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
	}, [searchAddonRef, searchUi.query]);

	// 上一个匹配：优先使用输入框当前值，否则回退搜索状态关键词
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
	}, [searchAddonRef, searchUi.query]);

	return { searchUi, setSearchUi, findInputRef, closeFind, onFindNext, onFindPrevious };
}
