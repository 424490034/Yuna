import { useCallback, useRef } from 'react';
import { readLocal, writeLocal } from '../utils/localStore';
import { partsToSegments, type UserMessagePart } from '../utils/messageParts';
import { segmentsToWireText } from '../utils/composerSegments';

/** 历史记录本地存储 key（V2：结构化 parts，chip 随历史恢复；上限 50 条去重 MRU） */
const COMPOSER_INPUT_HISTORY_KEY = 'yuna.composerInputHistoryV2';
const COMPOSER_INPUT_HISTORY_LIMIT = 50;

/** 本地导航栈容量（含未发送草稿；超出丢弃最旧条目） */
const COMPOSER_NAV_STACK_LIMIT = 100;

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
	// info 递增 epoch：所有 hook 实例的内存导航栈在下次浏览前强制重建（清除立即对内存栈生效）
	historyStoreEpoch += 1;
}

/** 持久化历史世代计数（内存栈失效检测；设置页清除时递增） */
let historyStoreEpoch = 0;

/**
 * 条目等价键（wire 文本，按内容字符串比较判定同一历史条目）。
 * 与渲染层内容检测键同口径：parts → partsToSegments → segmentsToWireText，
 * 保证「浏览写回后的 DOM 回读键」与「命中条目键」严格一致（否则浏览态会被误杀）。
 */
function entryKeyOf(parts: UserMessagePart[]): string {
	return segmentsToWireText(partsToSegments(parts));
}

/** 条目是否多行（wire 文本含换行；锚点判定用） */
function isMultiLineParts(parts: UserMessagePart[]): boolean {
	return entryKeyOf(parts).includes('\n');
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

/** 历史浏览结果：parts 为空数组表示回到末端空态（清空输入） */
export type ComposerHistoryHit = {
	parts: UserMessagePart[];
	/** 恢复条目后的光标锚点：单行锚末尾，多行 ↑ 顶部 / ↓ 底部 */
	anchor: 'start' | 'end';
};

/**
 * 对话输入框历史浏览（↑/↓ 在最近输入间切换）。
 *
 * 采用「显式进入、编辑即退出」的浏览态模型：
 * - 空态门控由消费方（ChatComposer）保证：输入框有内容且未浏览时 ↑↓ 纯光标移动
 * - 单一本地导航栈（含持久化历史 + 未发送草稿），[最新...最旧] 按入栈时间线排序
 * - 游标 -1=未浏览（浏览态外）；浏览中 ↑ 游标增（取更旧）、↓ 游标减（取更新）
 * - notifyContentChanged(contentKey)：用户编辑即退出浏览态（此后 ↑ 从栈顶开始）；
 *   contentKey 与最近浏览写回键相同视为浏览替换自身，不退出
 * - ↓ 回到栈顶再按返回 []（清空输入回末端空态）
 * - push（发送）：写持久化历史（上限 50 条）+ 压本地栈顶；不清草稿条目
 * - rememberDraft：显式暂存未发送草稿，仅内存不持久化，随本地栈容量（100）淘汰
 */
export function useComposerInputHistory() {
	// 本地导航栈：[最新...最旧]；持久化历史懒加载 + 草稿/发送条目按时间线压栈
	const stackRef = useRef<UserMessagePart[][] | null>(null);
	// 游标：-1=未浏览；0=栈顶（最新）；stack.length-1=最旧
	const cursorRef = useRef<number>(-1);
	// 最近一次浏览写回的条目键（''=无）；检测器据此区分「浏览替换」与「用户编辑」
	const lastHitKeyRef = useRef<string>('');
	// 内存栈对应的持久化世代（落后于模块级 epoch 时强制重建栈）
	const stackEpochRef = useRef<number>(historyStoreEpoch);

	/** 懒加载本地导航栈（持久化历史被设置页清除后 epoch 变化，强制重建内存栈） */
	const ensureStack = useCallback((): UserMessagePart[][] => {
		if (stackRef.current === null || stackEpochRef.current !== historyStoreEpoch) {
			stackRef.current = readHistoryStore();
			stackEpochRef.current = historyStoreEpoch;
		}
		return stackRef.current;
	}, []);

	/** 游标回末端并退出浏览态 */
	const resetCursor = useCallback(() => {
		cursorRef.current = -1;
	}, []);

	/** 发送成功后记录输入（持久化去重 + 压本地栈顶 + 退出浏览态；草稿条目保留） */
	const push = useCallback(
		(parts: UserMessagePart[]) => {
			if (entryKeyOf(parts).trim().length === 0) {
				return;
			}
			const key = entryKeyOf(parts);
			const mru = readHistoryStore().filter((e) => entryKeyOf(e) !== key);
			mru.unshift(parts);
			writeHistoryStore(mru.slice(0, COMPOSER_INPUT_HISTORY_LIMIT));
			const stack = ensureStack();
			// 连续重复不入栈（栈顶与本次发送内容相同则只刷新持久化元数据）
			if (stack.length === 0 || entryKeyOf(stack[0]!) !== key) {
				stack.unshift(parts);
				if (stack.length > COMPOSER_NAV_STACK_LIMIT) {
					stack.length = COMPOSER_NAV_STACK_LIMIT;
				}
			}
			resetCursor();
		},
		[ensureStack, resetCursor]
	);

	/** 是否处于历史浏览态（消费方据此门控：浏览态内首/末行 ↑↓ 切历史，浏览态外纯光标移动） */
	const isBrowsing = useCallback((): boolean => {
		return cursorRef.current !== -1;
	}, []);

	/**
	 * 浏览历史：dir=1 取更旧一条（↑），dir=-1 回退（↓）。
	 * 返回条目与光标锚点（[] 表示清空输入回到末端空态）；null 表示无可切换内容。
	 * 命中时记住条目 wire 键：检测器据此区分「浏览替换」与「用户编辑」（浏览替换不退出浏览态）。
	 */
	const browse = useCallback(
		(dir: 1 | -1): ComposerHistoryHit | null => {
			const stack = ensureStack();
			const len = stack.length;
			if (len === 0) {
				return null;
			}
			if (dir === 1) {
				// ↑：未浏览取栈顶（最新）；已到最旧无可切换
				if (cursorRef.current === -1) {
					cursorRef.current = 0;
				} else if (cursorRef.current >= len - 1) {
					return null;
				} else {
					cursorRef.current += 1;
				}
			} else {
				// ↓：未浏览时无可切换（空态门控下 ↓ 仅在浏览态触发）
				if (cursorRef.current === -1) {
					return null;
				}
				// 栈顶（最新条目）再 ↓ 回到末端空态
				if (cursorRef.current === 0) {
					resetCursor();
					lastHitKeyRef.current = '';
					ariaAnnounce('');
					return { parts: [], anchor: 'end' };
				}
				cursorRef.current -= 1;
			}
			const hit = stack[cursorRef.current];
			if (!hit) {
				resetCursor();
				lastHitKeyRef.current = '';
				return null;
			}
			const key = entryKeyOf(hit);
			lastHitKeyRef.current = key;
			ariaAnnounce(key);
			return {
				parts: hit,
				// 锚点：单行条目两方向均锚末尾；多行条目 ↑ 顶部 / ↓ 底部
				anchor: isMultiLineParts(hit) ? (dir === 1 ? 'start' : 'end') : 'end',
			};
		},
		[ensureStack, resetCursor]
	);

	/**
	 * 内容变更通知（携带变更后内容键）：浏览态下用户编辑即退出（游标回末端），
	 * 此后 ↑ 重新从栈顶开始；与最近一次浏览写回键相同视为浏览替换自身，不退出。
	 */
	const notifyContentChanged = useCallback(
		(contentKey?: string) => {
			if (cursorRef.current === -1) {
				return;
			}
			if (contentKey !== undefined && lastHitKeyRef.current === contentKey) {
				return;
			}
			resetCursor();
			lastHitKeyRef.current = '';
		},
		[resetCursor]
	);

	/**
	 * 显式暂存当前草稿（未发送内容被宿主替换前调用，如捕获分发清空输入框前）。
	 * 仅内存不持久化；连续重复不入栈；压栈后退出浏览态（↑ 从草稿开始）。
	 */
	const rememberDraft = useCallback(
		(parts: UserMessagePart[]) => {
			if (entryKeyOf(parts).trim().length === 0) {
				return;
			}
			const key = entryKeyOf(parts);
			const stack = ensureStack();
			// 连续重复不入栈（与持久化历史的去重策略一致）
			if (stack.length > 0 && entryKeyOf(stack[0]!) === key) {
				return;
			}
			stack.unshift(parts);
			if (stack.length > COMPOSER_NAV_STACK_LIMIT) {
				stack.length = COMPOSER_NAV_STACK_LIMIT;
			}
			resetCursor();
		},
		[ensureStack, resetCursor]
	);

	/** 清空历史（设置页「清除对话输入历史」入口；含内存栈中的未发送草稿与浏览态） */
	const clear = useCallback(() => {
		clearComposerInputHistoryStore();
		stackRef.current = null;
		stackEpochRef.current = historyStoreEpoch;
		cursorRef.current = -1;
		lastHitKeyRef.current = '';
	}, []);

	return { push, browse, clear, notifyContentChanged, rememberDraft, isBrowsing };
}
