import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { SearchAddon, ISearchOptions, ISearchResultChangeEvent } from '@xterm/addon-search';

// 搜索 hook 依赖：终端 / 搜索 addon 引用（引擎持有）与搜索打开回调桥接
export type PtyTerminalSearchDeps = {
	termRef: MutableRefObject<XTerm | null>;
	searchAddonRef: MutableRefObject<SearchAddon | null>;
	openSearchFromSelectionRef: MutableRefObject<(term: XTerm) => void>;
	active: boolean;
};

// 搜索状态（对应 VS Code SimpleFindWidget：查询词与三开关跨开关保持，不因关闭重置）
export type PtyTerminalSearchState = {
	open: boolean;
	query: string;
	caseSensitive: boolean;
	wholeWord: boolean;
	regex: boolean;
};

// 结果计数（SearchAddon.onDidChangeResults；resultIndex 为 -1 表示超出高亮上限或无匹配）
export type PtyTerminalSearchResult = { resultIndex: number; resultCount: number };

// 搜索 hook：搜索栏状态、输入框引用、上下匹配与打开搜索（从选区）
export function usePtyTerminalSearch(deps: PtyTerminalSearchDeps): {
	searchUi: PtyTerminalSearchState;
	setSearchUi: Dispatch<SetStateAction<PtyTerminalSearchState>>;
	findInputRef: MutableRefObject<HTMLInputElement | null>;
	result: PtyTerminalSearchResult;
	closeFind: () => void;
	onFindNext: () => void;
	onFindPrevious: () => void;
} {
	const { termRef, searchAddonRef, openSearchFromSelectionRef, active } = deps;
	// 搜索栏 UI 状态：open 控制显隐；query 与三个开关在关闭后保持（上游 SimpleFindWidget 语义）
	const [searchUi, setSearchUi] = useState<PtyTerminalSearchState>({
		open: false,
		query: '',
		caseSensitive: false,
		wholeWord: false,
		regex: false,
	});
	// 结果计数：n/m 显示（SearchAddon.onDidChangeResults）
	const [result, setResult] = useState<PtyTerminalSearchResult>({ resultIndex: -1, resultCount: 0 });
	// 搜索输入框引用：打开时聚焦并选中
	const findInputRef = useRef<HTMLInputElement | null>(null);
	// 搜索选项最新引用：结果事件与查找回调闭包读取
	const optionsRef = useRef({ caseSensitive: false, wholeWord: false, regex: false });
	optionsRef.current = {
		caseSensitive: searchUi.caseSensitive,
		wholeWord: searchUi.wholeWord,
		regex: searchUi.regex,
	};

	// 组装查找选项（上游 terminalFindWidget.find 的 options 组装）
	const buildOptions = useCallback((incremental: boolean): ISearchOptions => {
		const toggles = optionsRef.current;
		return {
			regex: toggles.regex,
			wholeWord: toggles.wholeWord,
			caseSensitive: toggles.caseSensitive,
			...(incremental ? { incremental: true } : {}),
			decorations: {
				matchOverviewRuler: '#888888',
				activeMatchColorOverviewRuler: '#ffff00',
				matchBackground: '#888888',
				activeMatchBackground: '#ffff00',
			},
		};
	}, []);

	// 带事件包装的查找（上游 _findNextWithEvent / _findPreviousWithEvent：查找后一次性
	// 注册选区变化监听，选中内容变化时清除当前高亮活动装饰）
	const findWithEvent = useCallback(
		async (previous: boolean, term: XTerm, addon: SearchAddon, term0: string, incremental: boolean) => {
			const options = buildOptions(incremental);
			if (previous) {
				addon.findPrevious(term0, options);
			} else {
				addon.findNext(term0, options);
			}
			// 一次性语义（上游 Event.once）：选区第一次变化后清除活动装饰并退订
			const once = term.onSelectionChange(() => {
				once.dispose();
				addon.clearActiveDecoration();
			});
		},
		[buildOptions],
	);

	// 从当前选区打开搜索（快捷键触发），经引擎桥接引用注入避免 hooks 循环依赖
	// （上游 reveal：初始输入 = 不含换行的选区文本，否则沿用上次查询词）
	openSearchFromSelectionRef.current = (term: XTerm) => {
		const selected = term.getSelection();
		const initialInput = selected && !selected.includes('\n') ? selected : undefined;
		setSearchUi((prev) => ({
			...prev,
			open: true,
			query: initialInput ?? prev.query,
		}));
	};

	// 打开瞬间：聚焦输入框并全选（上游 reveal → super.reveal(initialInput)）
	// 首次增量查找由下方查询词 effect 在打开后一并执行（选区词已写入 query）
	useEffect(() => {
		if (!searchUi.open || !active) {
			return;
		}
		const id = requestAnimationFrame(() => {
			findInputRef.current?.focus();
			findInputRef.current?.select();
		});
		return () => cancelAnimationFrame(id);
	}, [searchUi.open, active]);

	// 查询词/开关变化（含打开瞬间带入选区词）：增量查找（上游 _onInputChanged → findPrevious incremental；
	// 开关切换即时重查，对应上游 onFindReplaceStateChange → show 的行为）
	useEffect(() => {
		if (!searchUi.open || !active) {
			return;
		}
		const term = termRef.current;
		const addon = searchAddonRef.current;
		if (!term || !addon) {
			return;
		}
		const q = searchUi.query;
		if (!q) {
			addon.clearDecorations();
			setResult({ resultIndex: -1, resultCount: 0 });
			return;
		}
		void findWithEvent(true, term, addon, q, true);
	}, [
		searchUi.open,
		searchUi.query,
		searchUi.caseSensitive,
		searchUi.wholeWord,
		searchUi.regex,
		active,
		termRef,
		searchAddonRef,
		findWithEvent,
	]);

	// 结果计数订阅：搜索期间随 SearchAddon 结果变化刷新（上游 updateResultCount）
	useEffect(() => {
		if (!searchUi.open) {
			return;
		}
		const addon = searchAddonRef.current;
		if (!addon) {
			return;
		}
		const sub = addon.onDidChangeResults((event: ISearchResultChangeEvent) => {
			setResult({ resultIndex: event.resultIndex, resultCount: event.resultCount });
		});
		return () => sub.dispose();
	}, [searchUi.open, searchAddonRef]);

	// 关闭搜索并清理高亮装饰，焦点归还终端（上游 hide：clearSearchDecorations + focus）
	const closeFind = useCallback(() => {
		searchAddonRef.current?.clearDecorations();
		setSearchUi((prev) => ({ ...prev, open: false }));
		setResult({ resultIndex: -1, resultCount: 0 });
		termRef.current?.focus();
	}, [searchAddonRef, termRef]);

	// 下一个匹配：优先使用输入框当前值，否则回退搜索状态关键词（上游 find(false)）
	const onFindNext = useCallback(() => {
		const term = termRef.current;
		const addon = searchAddonRef.current;
		if (!term || !addon) {
			return;
		}
		const q = findInputRef.current?.value ?? searchUi.query;
		if (q) {
			void findWithEvent(false, term, addon, q, false);
		}
	}, [searchAddonRef, searchUi.query, termRef, findWithEvent]);

	// 上一个匹配（上游 find(true)）
	const onFindPrevious = useCallback(() => {
		const term = termRef.current;
		const addon = searchAddonRef.current;
		if (!term || !addon) {
			return;
		}
		const q = findInputRef.current?.value ?? searchUi.query;
		if (q) {
			void findWithEvent(true, term, addon, q, false);
		}
	}, [searchAddonRef, searchUi.query, termRef, findWithEvent]);

	return { searchUi, setSearchUi, findInputRef, result, closeFind, onFindNext, onFindPrevious };
}
