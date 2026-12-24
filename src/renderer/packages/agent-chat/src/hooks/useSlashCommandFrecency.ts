/**
 * useSlashCommandFrecency — 斜杠命令使用统计的读取、记录与防抖落盘。
 *
 * 存储位置：`settings` workspace 域的 `slashCommandUsage` 键；
 * 记录时内存即时生效，连续多次选择合并为一次防抖写入。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	normalizeSlashCommandUsage,
	recordSlashCommandUse,
	type SlashCommandUsage,
} from '../utils/composerCommandFrecency';

/** 设置键 */
const USAGE_SETTING_KEY = 'slashCommandUsage';

/** 防抖写盘时长（毫秒） */
const WRITE_DEBOUNCE_MS = 400;

/** 返回值 */
export interface SlashCommandFrecencyHandle {
	/** 当前使用统计 */
	usage: SlashCommandUsage;
	/** 记录一次命令使用 */
	record: (name: string) => void;
}

/** 斜杠命令使用统计 hook */
export function useSlashCommandFrecency(): SlashCommandFrecencyHandle {
	const [usage, setUsage] = useState<SlashCommandUsage>({});
	/** 最新统计（连续选择时同步读写，避免 state 未刷新丢记录） */
	const usageRef = useRef<SlashCommandUsage>({});
	/** 待落盘快照与防抖定时器 */
	const pendingRef = useRef<SlashCommandUsage | null>(null);
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 立即写出待落盘快照 */
	const flush = useCallback(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current);
			timerRef.current = null;
		}
		const pending = pendingRef.current;
		pendingRef.current = null;
		const shell = window.yunaShell;
		if (pending && shell) {
			void shell.invoke('settings:set', { [USAGE_SETTING_KEY]: pending }, { scope: 'workspace' });
		}
	}, []);

	// 挂载读取一次（失败保持空表，不阻断补全）
	useEffect(() => {
		let cancelled = false;
		const shell = window.yunaShell;
		if (!shell) {
			return undefined;
		}
		void (async () => {
			try {
				const result = (await shell.invoke('settings:get')) as { slashCommandUsage?: unknown } | null;
				if (cancelled) {
					return;
				}
				const next = normalizeSlashCommandUsage(result?.slashCommandUsage);
				usageRef.current = next;
				setUsage(next);
			} catch {
				// info 读取失败按空表继续
			}
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	// 卸载时立即写出未落盘记录
	useEffect(() => () => flush(), [flush]);

	/** 记录一次使用（空名忽略；内存即时生效，落盘合并到防抖窗口） */
	const record = useCallback(
		(name: string) => {
			const next = recordSlashCommandUse(usageRef.current, name, Date.now());
			if (next === usageRef.current) {
				return;
			}
			usageRef.current = next;
			setUsage(next);
			pendingRef.current = next;
			if (timerRef.current) {
				clearTimeout(timerRef.current);
			}
			timerRef.current = setTimeout(flush, WRITE_DEBOUNCE_MS);
		},
		[flush],
	);

	return useMemo(() => ({ usage, record }), [usage, record]);
}
