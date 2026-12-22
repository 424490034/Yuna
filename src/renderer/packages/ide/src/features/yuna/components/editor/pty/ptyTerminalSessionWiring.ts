import type { Terminal } from '@xterm/xterm';
import type { MutableRefObject } from 'react';
import { createTerminalWriteBatcher, type TerminalWriteBatcher } from '../../terminalShared/terminalWriteBatcher';

// 会话数据壳：引擎守卫后已确认具备数据订阅能力
export type PtyTerminalSessionShell = {
	invoke(channel: string, ...args: unknown[]): Promise<unknown>;
	subscribeTerminalSessionData(callback: (id: string, data: string, seq: number) => void): () => void;
	subscribeTerminalSessionExit?(callback: (id: string, code: unknown) => void): () => void;
};

// 会话装配依赖：数据壳、会话 id、终端、退出回调与 cwd 防抖定时器
export type PtyTerminalSessionDeps = {
	shell: PtyTerminalSessionShell;
	sessionId: string;
	term: Terminal;
	cwdRef: MutableRefObject<string>;
	cwdRefreshTimerRef: MutableRefObject<number | null>;
	onExit(): void;
	/** 订阅/回放失败回调（错误信息落 UI，替代历史静默吞错） */
	onSubscribeError?: (message: string) => void;
};

// 会话装配结果：数据写入与整体清理两段，保持与既有清理顺序一致
export type PtyTerminalSessionWiring = {
	disposeData(): void;
	disposeSession(): void;
};

// 会话装配：历史回放 + 数据/退出订阅 + cwd 刷新防抖 + 输入写回
export function wirePtyTerminalSession(deps: PtyTerminalSessionDeps): PtyTerminalSessionWiring {
	const { shell, sessionId, term, cwdRef, cwdRefreshTimerRef, onExit, onSubscribeError } = deps;

	let cancelled = false;
	let seenSeq = 0;
	// 输出写入合批器：编辑器内终端与独立终端窗同构，按帧合并当前页内数据到达的多个输出块，
	// 避免 xterm 逐条 IPC 解析/渲染占满渲染主线程（高频 bash/agent 输出时尤其明显）。
	const writeBatcher: TerminalWriteBatcher = createTerminalWriteBatcher({
		write: (data) => {
			term.write(data);
		},
	});

	// 会话历史回放：附着时写入既有内容，按 seq 去重，alive 为 false 时回调退出
	void shell
		.invoke('term:sessionSubscribe', sessionId)
		.then((raw) => {
			const sub = raw as { ok?: boolean; error?: string; slice?: { content?: string; seq?: number; alive?: boolean } };
			// 订阅被拒（window-not-found / session-forbidden / invalid-params）或响应畸形：落 UI 可见错误
			if (cancelled) {
				return;
			}
			if (!sub.ok || !sub.slice) {
				onSubscribeError?.(sub.error || 'unexpected-session-subscribe-response');
				return;
			}
			seenSeq = typeof sub.slice.seq === 'number' ? sub.slice.seq : 0;
			if (sub.slice.content) {
				writeBatcher.enqueue(sub.slice.content);
			}
			if (sub.slice.alive === false) {
				onExit();
			}
		})
		.catch((err: unknown) => {
			if (cancelled) {
				return;
			}
			onSubscribeError?.(err instanceof Error ? err.message : String(err));
		});

	// 刷新当前会话工作目录（快捷键依赖真实 cwd，失败静默保持旧值）
	const refreshCwd = () => {
		void shell
			.invoke('term:sessionInfo', sessionId)
			.then((raw) => {
				const res = raw as { ok?: boolean; session?: { cwd?: string } } | null;
				const nextCwd = res?.session?.cwd;
				if (typeof nextCwd === 'string' && nextCwd) {
					cwdRef.current = nextCwd;
				}
			})
			.catch(() => {
				/* ignore */
			});
	};

	// 会话数据订阅：写入终端并在输出后防抖刷新 cwd（600ms）
	const unsubData = shell.subscribeTerminalSessionData((id, data, seq) => {
		if (id !== sessionId) {
			return;
		}
		if (seq && seq <= seenSeq) {
			return;
		}
		seenSeq = seq || seenSeq + 1;
		writeBatcher.enqueue(data);
		if (cwdRefreshTimerRef.current !== null) {
			window.clearTimeout(cwdRefreshTimerRef.current);
		}
		cwdRefreshTimerRef.current = window.setTimeout(() => {
			cwdRefreshTimerRef.current = null;
			refreshCwd();
		}, 600);
	});

	// 会话退出订阅：同会话退出时回调
	const unsubExit =
		shell.subscribeTerminalSessionExit?.((id) => {
			if (id === sessionId) {
				onExit();
			}
		}) ?? (() => {});

	// 订阅完成后立即刷新一次当前会话工作目录
	refreshCwd();

	// 输入写回：终端键入数据直通会话
	const onDataDisposer = term.onData((data) => {
		void shell.invoke('term:sessionWrite', sessionId, data);
	});

	// 卸载时先移除输入写回监听（保持与既有清理顺序一致）
	const disposeData = (): void => {
		onDataDisposer.dispose();
		writeBatcher.dispose();
	};

	// 卸载时清理 cwd 防抖、取消回放并退订会话
	const disposeSession = (): void => {
		if (cwdRefreshTimerRef.current !== null) {
			window.clearTimeout(cwdRefreshTimerRef.current);
			cwdRefreshTimerRef.current = null;
		}
		cancelled = true;
		void shell.invoke('term:sessionUnsubscribe', sessionId).catch(() => {
			/* ignore */
		});
		unsubData();
		unsubExit();
	};

	return { disposeData, disposeSession };
}
