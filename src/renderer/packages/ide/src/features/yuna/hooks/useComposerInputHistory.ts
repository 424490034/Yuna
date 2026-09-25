import { useCallback, useRef } from 'react';
import { readLocal, writeLocal } from '../utils/localStore';
import { deriveContentFromParts, type UserMessagePart } from '../utils/messageParts';

/** 历史记录本地存储 key（V2：结构化 parts，chip 随历史恢复；上限 50 条去重 MRU） */
const COMPOSER_INPUT_HISTORY_KEY = 'yuna.composerInputHistoryV2';
const COMPOSER_INPUT_HISTORY_LIMIT = 50;

/** 读取本地历史（store 库 get 已自动反序列化；结构异常项丢弃；MRU 序 [最新...最旧]） */
function readHistoryStore(): UserMessagePart[][] {
	const raw = readLocal<UserMessagePart[][] | undefined>(COMPOSER_INPUT_HISTORY_KEY, undefined);
	if (!Array.isArray(raw)) {
		return [];
	}
	return raw.filter(
		(entry): entry is UserMessagePart[] => Array.isArray(entry) && entry.length > 0,
	);
}

/** 写入本地历史（store 库自动序列化；静默失败不打断输入） */
function writeHistoryStore(history: UserMessagePart[][]): void {
	try {
		writeLocal(COMPOSER_INPUT_HISTORY_KEY, history);
	} catch {
		/* ignore */
	}
}

/** 清空持久化历史（设置页「清除对话输入历史」入口；模块级供非 hook 上下文调用） */
export function clearComposerInputHistoryStore(): void {
	writeHistoryStore([]);
}

/** 条目等价键（wire 文本，按内容字符串比较判定同一历史条目） */
function entryKeyOf(parts: UserMessagePart[]): string {
	return deriveContentFromParts(parts);
}

/** 无障碍播报（aria-live polite + role=status，屏幕阅读器即时播报） */
let ariaLiveEl: HTMLElement | null = null;
function ariaAnnounce(text: string): void {
	if (typeof document === 'undefined') {
		return;
	}
	if (!ariaLiveEl) {
		ariaLiveEl = document.createElement('div');
		ariaLiveEl.className = 'ref-visually-hidden';
		ariaLiveEl.setAttribute('aria-live', 'polite');
		ariaLiveEl.setAttribute('role', 'status');
		document.body.appendChild(ariaLiveEl);
	}
	ariaLiveEl.textContent = text;
}

/** 光标是否位于首行（↑ 切历史的前置条件，避免干扰多行编辑中间导航） */
export function isCaretAtFirstLineOf(root: HTMLElement): boolean {
	const sel = window.getSelection();
	if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
		return true;
	}
	const range = sel.getRangeAt(0).cloneRange();
	range.selectNodeContents(root);
	range.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
	return !range.toString().includes('\n');
}

/** 光标是否位于末行（↓ 回退的前置条件） */
export function isCaretAtLastLineOf(root: HTMLElement): boolean {
	const sel = window.getSelection();
	if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
		return true;
	}
	const range = sel.getRangeAt(0).cloneRange();
	range.selectNodeContents(root);
	range.setStart(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset);
	return !range.toString().includes('\n');
}

/**
 * 对话输入框历史浏览（↑/↓ 在最近发送的输入间切换）。
 *
 * 采用 overlay 记忆模型：
 * - 游标 cursor ∈ [0, len]；len 为「末端哨兵」（未提交的当前输入）
 * - 条目为结构化 UserMessagePart[]（@文件/图片/skill/command chip 随历史恢复）
 * - 每次导航前把当前输入按浏览位置存入 overlay（current 非空时）
 * - 翻回某位置时优先取 overlay——对历史条目的编辑按位置记忆，翻回即恢复
 * - ↓ 回到末端恢复编辑中的草稿（overlay[len]）；无草稿返回 []（清空回末端空态）
 * - 发送成功 push：全量 MRU 去重、游标回末端、清空 overlay
 * - 历史持久化 localStorage（上限 50 条）
 */
export function useComposerInputHistory() {
	// 内部统一存储方向：ordered = [最旧, ..., 最新]（localStorage 为 MRU 反序）
	const orderedRef = useRef<UserMessagePart[][] | null>(null);
	// 游标：0=最旧前（isAtStart），ordered.length=末端哨兵
	const cursorRef = useRef<number>(0);
	// 按浏览位置保存的当前输入覆盖层（overlay[i] 覆盖 ordered[i]）
	const overlayRef = useRef<(UserMessagePart[] | undefined)[]>([]);

	/** 发送成功后记录输入（去重 + 游标回末端 + 清空 overlay） */
	const push = useCallback((parts: UserMessagePart[]) => {
		if (entryKeyOf(parts).trim().length === 0) {
			return;
		}
		const key = entryKeyOf(parts);
		const mru = readHistoryStore().filter((e) => entryKeyOf(e) !== key);
		mru.unshift(parts);
		writeHistoryStore(mru.slice(0, COMPOSER_INPUT_HISTORY_LIMIT));
		orderedRef.current = null;
		cursorRef.current = 0;
		overlayRef.current = [];
	}, []);

	/**
	 * 浏览历史：dir=1 取更旧一条（↑），dir=-1 回退（↓）。
	 * 返回该位置的 parts（[] 表示清空输入回到末端空态）；null 表示无可切换内容。
	 */
	const browse = useCallback((dir: 1 | -1, current: UserMessagePart[]): UserMessagePart[] | null => {
		// 懒加载并转 VS Code 方向（最新在尾）
		if (orderedRef.current === null) {
			orderedRef.current = [...readHistoryStore()].reverse();
			cursorRef.current = orderedRef.current.length;
			overlayRef.current = [];
		}
		const ordered = orderedRef.current;
		const len = ordered.length;
		if (len === 0) {
			return null;
		}
		const overlay = overlayRef.current;
		if (dir === 1) {
			// ↑：isAtStart（已到最旧）时无可切换
			if (cursorRef.current === 0) {
				return null;
			}
			// info 当前输入非空则按浏览位置保存（VS Code overlay 语义；浏览中编辑不丢）
			if (entryKeyOf(current).trim().length > 0) {
				overlay[cursorRef.current] = current;
			}
			cursorRef.current = Math.max(cursorRef.current - 1, 0);
			const hit = overlay[cursorRef.current] ?? ordered[cursorRef.current];
			ariaAnnounce(entryKeyOf(hit));
			return hit;
		}
		// ↓：isAtEnd（末端且无末端 overlay）时无可切换
		if (cursorRef.current >= Math.max(len, overlay.length)) {
			return null;
		}
		if (entryKeyOf(current).trim().length > 0) {
			overlay[cursorRef.current] = current;
		}
		cursorRef.current = Math.min(cursorRef.current + 1, len);
		const hit = overlay[cursorRef.current] ?? ordered[cursorRef.current] ?? [];
		ariaAnnounce(hit.length > 0 ? entryKeyOf(hit) : '');
		return hit;
	}, []);

	/** 清空历史（设置页「清除对话输入历史」入口） */
	const clear = useCallback(() => {
		clearComposerInputHistoryStore();
		orderedRef.current = null;
		cursorRef.current = 0;
		overlayRef.current = [];
	}, []);

	return { push, browse, clear };
}
