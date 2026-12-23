import { flushSync } from 'react-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import { segmentsContentKey, type ComposerSegment } from '../utils/composerSegments';

/** 输入草稿回流到宿主的默认防抖窗口（毫秒） */
const DEFAULT_COMMIT_DEBOUNCE_MS = 120;

/** 输入草稿隔离参数 */
export interface ComposerDraftIsolationParams {
	/** 宿主持有的输入片段（外部修改如切换会话/语音插入会驱动回显） */
	value: ComposerSegment[];
	/** 回流入口：把本地草稿提交给宿主状态 */
	onCommit: (next: ComposerSegment[]) => void;
	/** 回流防抖窗口（毫秒；缺省 120） */
	debounceMs?: number;
}

/** 输入草稿隔离结果 */
export interface ComposerDraftIsolationResult {
	/** 本地草稿（输入框渲染数据源，按键只驱动输入区自身重渲染） */
	draft: ComposerSegment[];
	/** 写入本地草稿（同步更新 DOM 数据源，防抖回流宿主） */
	setDraft: (next: ComposerSegment[] | ((prev: ComposerSegment[]) => ComposerSegment[])) => void;
	/** 立即回流（发送/失焦用；sync=true 时同步提交，保证宿主发送读取到最新内容） */
	flush: (sync?: boolean) => void;
}

/**
 * 输入草稿状态下沉：本地优先承接每一次按键，宿主状态按防抖窗口合并回流，
 * 避免每次按键触发全壳重渲染；发送前 flush(true) 同步提交，保证发送内容完整。
 */
export function useComposerDraftIsolation(
	params: ComposerDraftIsolationParams
): ComposerDraftIsolationResult {
	const debounceMs = params.debounceMs ?? DEFAULT_COMMIT_DEBOUNCE_MS;
	const initialKey = segmentsContentKey(params.value);
	/** 本地草稿（输入区唯一数据源） */
	const [draft, setDraftState] = useState<ComposerSegment[]>(params.value);
	/** 本地草稿的渲染期镜像（回调内读取最新值） */
	const draftRef = useRef<ComposerSegment[]>(params.value);
	/** 宿主当前已持有/最近一次回流的草稿键（用于区分回声与外部修改） */
	const committedKeyRef = useRef<string>(initialKey);
	/** 回流防抖定时器 */
	const timerRef = useRef<number | null>(null);
	/** 回流入口的渲染期镜像（避免依赖抖动重建定时器） */
	const onCommitRef = useRef(params.onCommit);
	onCommitRef.current = params.onCommit;
	/** 防抖窗口的渲染期镜像 */
	const debounceRef = useRef(debounceMs);
	debounceRef.current = debounceMs;

	/** 取消待执行的回流定时器 */
	const cancelTimer = useCallback(() => {
		if (timerRef.current !== null) {
			window.clearTimeout(timerRef.current);
			timerRef.current = null;
		}
	}, []);

	/** 立即回流当前草稿（已与宿主一致则跳过） */
	const flush = useCallback(
		(sync = false) => {
			cancelTimer();
			const current = draftRef.current;
			const key = segmentsContentKey(current);
			if (key === committedKeyRef.current) {
				return;
			}
			committedKeyRef.current = key;
			if (sync) {
				flushSync(() => {
					onCommitRef.current(current);
				});
				return;
			}
			onCommitRef.current(current);
		},
		[cancelTimer]
	);

	/** 写入本地草稿并安排防抖回流 */
	const setDraft = useCallback(
		(next: ComposerSegment[] | ((prev: ComposerSegment[]) => ComposerSegment[])) => {
			const resolved = typeof next === 'function' ? next(draftRef.current) : next;
			if (segmentsContentKey(resolved) === segmentsContentKey(draftRef.current)) {
				return;
			}
			draftRef.current = resolved;
			setDraftState(resolved);
			cancelTimer();
			timerRef.current = window.setTimeout(() => {
				timerRef.current = null;
				const current = draftRef.current;
				const key = segmentsContentKey(current);
				if (key === committedKeyRef.current) {
					return;
				}
				committedKeyRef.current = key;
				onCommitRef.current(current);
			}, debounceRef.current);
		},
		[cancelTimer]
	);

	/** 外部修改识别：宿主内容既非本地草稿也非最近回流值时才回显到本地 */
	useEffect(() => {
		const parentKey = segmentsContentKey(params.value);
		if (parentKey === segmentsContentKey(draftRef.current)) {
			committedKeyRef.current = parentKey;
			cancelTimer();
			return;
		}
		if (parentKey === committedKeyRef.current) {
			return;
		}
		cancelTimer();
		draftRef.current = params.value;
		committedKeyRef.current = parentKey;
		setDraftState(params.value);
	}, [params.value, cancelTimer]);

	/** 卸载时把未回流的草稿补交给宿主，避免切换会话丢失输入 */
	useEffect(() => {
		return () => {
			if (timerRef.current !== null) {
				window.clearTimeout(timerRef.current);
				timerRef.current = null;
				onCommitRef.current(draftRef.current);
			}
		};
	}, []);

	return { draft, setDraft, flush };
}
