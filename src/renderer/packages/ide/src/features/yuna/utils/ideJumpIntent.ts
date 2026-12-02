/**
 * IDE 侧跨界面跳转意图消费：把「来自 Harness 的 threadId」落到当前会话
 * 两个入口：首帧 URL 的 jump 参数、已开窗口被复用时的打开参数推送
 */

/** 跳转意图（仅消费本轮需要的字段，避免跨层类型耦合） */
interface JumpIntentLike {
	/** 目标界面 */
	target?: string;
	/** 目标会话 id */
	threadId?: string;
}

/** 事件名（既有会话聚焦通道，主工作区监听后加载消息） */
const FOCUS_THREAD_EVENT = 'yuna-shell:focusThread';

/** 首帧重试窗口（毫秒）：工作区挂载前派发会丢失，故在窗口内持续重试 */
const FIRST_FRAME_WINDOW_MS = 8_000;

/** 首帧重试间隔（毫秒） */
const FIRST_FRAME_INTERVAL_MS = 400;

/**
 * 解析跳转意图中的目标会话 id（仅 target=ide 时消费）。
 * @param intent 跳转意图
 * @returns 目标会话 id；无或非法时 undefined
 */
function threadIdOf(intent: JumpIntentLike | undefined): string | undefined {
	if (!intent || intent.target !== 'ide') {
		return undefined;
	}
	return typeof intent.threadId === 'string' && intent.threadId ? intent.threadId : undefined;
}

/**
 * 读取首帧 URL 携带的跳转意图。
 * @returns 跳转意图；无或非法时 undefined
 */
function readInitialIntent(): JumpIntentLike | undefined {
	try {
		const raw = new URLSearchParams(window.location.search).get('jump');
		if (!raw) {
			return undefined;
		}
		return JSON.parse(raw) as JumpIntentLike;
	} catch {
		return undefined;
	}
}

/**
 * 派发会话聚焦事件。
 * @param threadId 目标会话 id
 */
function focusThread(threadId: string): void {
	window.dispatchEvent(new CustomEvent(FOCUS_THREAD_EVENT, { detail: { threadId } }));
}

/**
 * 安装跳转意图消费（幂等；返回卸载函数）。
 * @returns 卸载函数
 */
export function installIdeJumpIntent(): () => void {
	// info 首帧 URL 携带的意图：工作区挂载后才能消费，窗口内按间隔重试派发
	const initialThreadId = threadIdOf(readInitialIntent());
	let retryTimer: number | undefined;
	if (initialThreadId) {
		const startedAt = Date.now();
		focusThread(initialThreadId);
		retryTimer = window.setInterval(() => {
			focusThread(initialThreadId);
			if (Date.now() - startedAt >= FIRST_FRAME_WINDOW_MS) {
				window.clearInterval(retryTimer);
				retryTimer = undefined;
			}
		}, FIRST_FRAME_INTERVAL_MS);
	}

	// info 已开窗口被复用时的推送：主进程在 URL 参数不生效时改走 IPC
	const unsubscribe = window.electron?.ide.onOpenWindowParams?.((params) => {
		const threadId = threadIdOf(params?.jump);
		if (threadId) {
			focusThread(threadId);
		}
	});

	return () => {
		if (retryTimer !== undefined) {
			window.clearInterval(retryTimer);
		}
		unsubscribe?.();
	};
}
