// info composer internal-URL 补全 hook（scheme:// token 触发；防抖/序号防竞态/上下键/回车插入）
import { useCallback, useEffect, useRef, useState } from 'react';

import {
	extractInternalUrlContext,
	isDirectoryCompletionValue,
	scoreUrlCompletions,
	type InternalUrlContext,
	type UrlCompletionItem,
} from '../utils/composerUrlToken';
import type { ComposerSegment } from '../utils/composerSegments';
import { snapshotDomRect, type CaretRectSnapshot } from '../utils/caretRectSnapshot';
import {
	applyUrlCompletionInsert,
	getCaretRectFromRichRoot,
	readSegmentsFromRoot,
	textBeforeCaretForAt,
	type FileChipDomHandlers,
} from '../utils/composerRichDom';
import { useUrlCompletions } from '../apis/urlCompletion';

// info composer 插槽
export type UrlComposerSlot = 'hero' | 'bottom' | 'inline';

// info 富文本根 refs
type RichRefs = {
	hero: React.RefObject<HTMLDivElement | null>;
	bottom: React.RefObject<HTMLDivElement | null>;
	inline: React.RefObject<HTMLDivElement | null>;
};

// info 键入防抖窗口（毫秒）
const URL_MENU_DEBOUNCE_MS = 50;

/**
 * internal-URL 补全菜单状态与交互（镜像 @ 提及 hook 的防抖/竞态/键盘语义）。
 * @param getSegmentsSetter 按插槽取段写回器
 * @param richRefs 富文本根 refs
 * @param opts 线程 id 与可补全 scheme（scheme 门禁）
 */
export function useComposerUrlCompletion(
	getSegmentsSetter: (slot: UrlComposerSlot) => React.Dispatch<React.SetStateAction<ComposerSegment[]>>,
	richRefs: RichRefs,
	opts: { threadId?: string; schemes?: readonly string[] },
) {
	// info 当前插槽
	const slotRef = useRef<UrlComposerSlot>('bottom');
	// info 菜单开启
	const [urlMenuOpen, setUrlMenuOpen] = useState(false);
	// info 候选
	const [urlMenuItems, setUrlMenuItems] = useState<UrlCompletionItem[]>([]);
	// info 高亮索引
	const [urlMenuHighlight, setUrlMenuHighlight] = useState(0);
	// info 光标矩形
	const [urlCaretRect, setUrlCaretRect] = useState<CaretRectSnapshot | null>(null);
	// info 当前令牌上下文（state：query 变化驱动重渲染与重取）
	const [urlContext, setUrlContext] = useState<InternalUrlContext | null>(null);
	// info 请求序号（防竞态）
	const seqRef = useRef(0);
	// info 候选拉取（手动）
	const [, fetchComplete] = useUrlCompletions();
	// info fetch 引用旁路（useRequest 返回引用不稳定）
	const fetchRef = useRef(fetchComplete);
	fetchRef.current = fetchComplete;
	// info 可补全 scheme 引用旁路
	const schemesRef = useRef(opts.schemes);
	schemesRef.current = opts.schemes;
	// info 线程 id 引用旁路
	const threadIdRef = useRef(opts.threadId);
	threadIdRef.current = opts.threadId;

	// info 取当前插槽的富文本根
	const getRich = useCallback(() => {
		switch (slotRef.current) {
			case 'hero':
				return richRefs.hero.current;
			case 'bottom':
				return richRefs.bottom.current;
			case 'inline':
				return richRefs.inline.current;
			default:
				return null;
		}
	}, [richRefs.hero, richRefs.bottom, richRefs.inline]);

	// info 关闭菜单（清上下文 + 使在途请求失效）
	const closeUrlMenu = useCallback(() => {
		setUrlContext(null);
		seqRef.current += 1;
		setUrlMenuOpen(false);
		setUrlCaretRect(null);
		setUrlMenuItems([]);
	}, []);

	// info 从富文本同步令牌状态（键入/光标移动后调用）
	const syncUrlFromRich = useCallback(
		(root: HTMLElement, slot: UrlComposerSlot) => {
			slotRef.current = slot;
			const slice = textBeforeCaretForAt(root);
			const ctx = extractInternalUrlContext(slice, schemesRef.current);
			if (!ctx) {
				closeUrlMenu();
				return;
			}
			setUrlContext(ctx);
			setUrlCaretRect(snapshotDomRect(getCaretRectFromRichRoot(root)));
			setUrlMenuOpen(true);
		},
		[closeUrlMenu]
	);

	// info 令牌签名（scheme + query）：变化才重新拉候选
	const contextSignature = urlMenuOpen && urlContext ? `${urlContext.scheme}\u0001${urlContext.query}` : '';

	// info 防抖拉候选（序号防竞态）
	useEffect(() => {
		if (!urlMenuOpen) {
			return;
		}
		const context = urlContext;
		if (!context) {
			return;
		}
		const seq = ++seqRef.current;
		setUrlMenuHighlight(0);
		const timer = window.setTimeout(() => {
			void (async () => {
				try {
					const resp = await fetchRef.current({
						data: { op: 'complete', scheme: context.scheme, query: context.query, threadId: threadIdRef.current },
					});
					if (seq !== seqRef.current) {
						return;
					}
					const scored = scoreUrlCompletions(context, resp?.data?.items ?? []);
					setUrlMenuItems(scored?.items ?? []);
				} catch {
					if (seq === seqRef.current) {
						setUrlMenuItems([]);
					}
				}
			})();
		}, URL_MENU_DEBOUNCE_MS);
		return () => {
			window.clearTimeout(timer);
		};
	}, [urlMenuOpen, contextSignature, urlContext]);

	// info 选中候选：替换令牌并关闭菜单
	const applyUrlSelection = useCallback(
		(item: UrlCompletionItem) => {
			const root = getRich();
			if (!root) {
				closeUrlMenu();
				return;
			}
			const handlers: FileChipDomHandlers = {
				onPreview: () => undefined,
				onStructureChange: () => getSegmentsSetter(slotRef.current)(readSegmentsFromRoot(root)),
			};
			const isDirectory = isDirectoryCompletionValue(item.value);
			applyUrlCompletionInsert(root, item.value, handlers, isDirectory);
			if (isDirectory) {
				// info 目录候选：级联补全（替换后令牌以 `/` 结尾，重新同步续触下一级）
				syncUrlFromRich(root, slotRef.current);
			} else {
				closeUrlMenu();
			}
		},
		[getRich, getSegmentsSetter, closeUrlMenu, syncUrlFromRich]
	);
	// info applyUrlSelection 引用旁路（避免键盘回调随依赖抖动重建）
	const applyRef = useRef(applyUrlSelection);
	applyRef.current = applyUrlSelection;

	// info 候选/高亮引用旁路（键盘回调读最新值）
	const itemsRef = useRef(urlMenuItems);
	const highlightRef = useRef(urlMenuHighlight);
	useEffect(() => {
		itemsRef.current = urlMenuItems;
		highlightRef.current = urlMenuHighlight;
	}, [urlMenuItems, urlMenuHighlight]);

	// info 键盘处理：上下键高亮 / 回车插入 / Esc 关闭（返回是否已消费）
	const handleUrlKeyDown = useCallback(
		(e: React.KeyboardEvent): boolean => {
			if (!urlMenuOpen) {
				return false;
			}
			if (itemsRef.current.length === 0) {
				if (e.key === 'Escape') {
					e.preventDefault();
					e.stopPropagation();
					closeUrlMenu();
					return true;
				}
				return false;
			}
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				setUrlMenuHighlight((h) => (h + 1) % itemsRef.current.length);
				return true;
			}
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				setUrlMenuHighlight((h) => (h - 1 + itemsRef.current.length) % itemsRef.current.length);
				return true;
			}
			if (e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				const list = itemsRef.current;
				const item = list[Math.min(highlightRef.current, list.length - 1)];
				if (item) {
					applyRef.current(item);
				}
				return true;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				closeUrlMenu();
				return true;
			}
			return false;
		},
		[urlMenuOpen, closeUrlMenu]
	);

	return {
		urlMenuOpen,
		urlMenuItems,
		urlMenuHighlight,
		setUrlMenuHighlight,
		urlCaretRect,
		syncUrlFromRich,
		applyUrlSelection,
		handleUrlKeyDown,
		closeUrlMenu,
	};
}
