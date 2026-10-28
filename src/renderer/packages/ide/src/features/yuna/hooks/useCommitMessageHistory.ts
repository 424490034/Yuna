import { useCallback, useRef } from 'react';

type Shell = NonNullable<Window['yunaShell']>;

/** 光标是否位于首行（↑ 切历史的前置条件，避免干扰多行编辑） */
export function isCursorAtFirstLine(el: HTMLTextAreaElement): boolean {
	return !el.value.slice(0, el.selectionStart).includes('\n');
}

/** 光标是否位于末行（↓ 切历史的前置条件，避免干扰多行编辑） */
export function isCursorAtLastLine(el: HTMLTextAreaElement): boolean {
	return !el.value.slice(el.selectionEnd).includes('\n');
}

/** git:logGraph 返回的提交条目（subject + 多行正文拼完整消息） */
interface HistoryCommit {
	subject: string;
	body?: string;
}

/**
 * 提交信息历史浏览（提交输入框 ↑/↓ 在最近提交信息间切换）。
 *
 * - ↑：取上一条（更旧）提交信息；首次切换前保存当前草稿
 * - ↓：回退到下一条（更新）；越过最新时恢复草稿
 * - 历史懒加载一次（最近 20 条提交主题），提交成功后重置索引
 */
export function useCommitMessageHistory(shell: Shell | undefined, rootKey: string) {
	// 历史栈（null = 尚未懒加载）
	const historyRef = useRef<string[] | null>(null);
	// 当前浏览索引（-1 = 停留在当前草稿）
	const indexRef = useRef(-1);
	// 离开草稿前的快照（↓ 越过最新时恢复）
	const draftRef = useRef('');

	/** 提交成功后重置浏览状态（下次 ↑ 从最新提交重新开始；历史缓存一并失效以拉取新提交） */
	const reset = useCallback(() => {
		indexRef.current = -1;
		historyRef.current = null;
	}, []);

	/** 浏览历史：dir=1 取更旧一条，dir=-1 回退；返回 null 表示无可切换内容 */
	const browse = useCallback(
		async (dir: 1 | -1, current: string): Promise<string | null> => {
			if (!shell) {
				return null;
			}
			if (historyRef.current === null) {
				try {
					// info 调用约定为 (maxCount, skip, refFilter, rootKey)：refFilter 留空取当前 HEAD 历史
					const r = (await shell.invoke('git:logGraph', 20, 0, '', rootKey)) as {
						ok?: boolean;
						commits?: HistoryCommit[];
					};
					// info 失败响应不缓存（下次按键重试）；成功但无提交按空历史处理
					if (r?.ok === false || !Array.isArray(r?.commits)) {
						return null;
					}
					// info 填充完整提交消息（subject + 多行正文）
					historyRef.current = r.commits
						.map((c) => (c.body && c.body.trim() ? `${c.subject}\n\n${c.body.trim()}` : c.subject))
						.filter((s): s is string => Boolean(s));
				} catch {
					// info 通道异常静默返回（不缓存，避免 unhandled rejection）
					return null;
				}
			}
			const hist = historyRef.current;
			if (!hist || hist.length === 0) {
				return null;
			}
			// 回退越过最新：恢复草稿
			if (dir === -1 && indexRef.current <= 0) {
				if (indexRef.current === 0) {
					indexRef.current = -1;
					return draftRef.current;
				}
				return null;
			}
			// 首次向上浏览：保存当前草稿
			if (indexRef.current === -1 && dir === 1) {
				draftRef.current = current;
			}
			const next = indexRef.current + (dir === 1 ? 1 : -1);
			// 已到最旧：保持不动
			if (next >= hist.length) {
				return null;
			}
			indexRef.current = next;
			return hist[next]!;
		},
		[shell, rootKey],
	);

	return { browse, reset };
}
