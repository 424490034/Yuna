/**
 * monacoServiceGraphReady — 官方服务图终态守卫
 *
 * 背景：@codingame/monaco-vscode-api 的服务集合（StandaloneServices）只在首次
 * initialize 时快照已注册的服务描述符；任何在官方 initialize(overrides) 完成**之前**
 * 的 editor.create 都会以空 override 冻结服务集合，缺失的 IMarkdownRendererService
 * 等真实现永远落到 unsupported 桩上（首个带 Markdown 服务的编辑器构造即抛错）。
 *
 * 终态判定（两路）：
 * - 引导 ready 或官方 initialize 成功：真服务集合就绪——立即放行；
 * - 引导 failed：只是包装超时放弃等待（官方 initialize 仍在后台），须轮询底层任务；
 *   只有底层成功才放行，底层初始化失败落定后必须返回 false（失败的服务图不可用于建编辑器）。
 *
 * idle 兜底：非编辑器布局窗口（设置面板 raw 配置对话框等）没有既有引导链，
 * 引导状态恒为 idle 时终态永不到达；等待前主动发起幂等引导（为服务图有效性
 * 本就必须先 initialize），使后续等待收敛到 ready/failed 终态。
 *
 * 安全边界：等待有上限（默认 120s，覆盖官方 initialize 的最坏主线程占用）；
 * 超限返回 false，调用方保持占位不创建编辑器（创建即有桩冻结风险）。
 */

/** 官方 initialize 落定轮询间隔（毫秒） */
const SETTLE_POLL_MS = 250;

/** 默认等待上限（毫秒）：覆盖引导 20s 包装超时后 initialize 的余量 */
const DEFAULT_SETTLE_TIMEOUT_MS = 120_000;

/** 读取官方 initialize 是否已以失败落定（失败的服务图不可再创建编辑器） */
async function isExtHostInitializeFailed(): Promise<boolean> {
	const runtime = await import('../../../../../agent-chat/src/extensions/extHostEntry');
	return runtime.isExtHostInitializeSettled() && !runtime.isExtHostInitializeSuccessful();
}

/**
 * 等待官方服务图到达终态（幂等：并发调用共享同一任务）。
 *
 * @param timeoutMs 等待上限（毫秒）；超限返回 false
 * @returns 可安全创建编辑器时 true；官方初始化失败或超限未落定返回 false
 */
export async function ensureMonacoServiceGraphReady(
	timeoutMs = DEFAULT_SETTLE_TIMEOUT_MS,
): Promise<boolean> {
	const boot = await import('../../../../../agent-chat/src/extensions/extHostBoot');
	const deadline = Date.now() + timeoutMs;
	// info idle 兜底：守卫消费方可能在无引导链的窗口（设置对话框编辑器），等待前先发起幂等引导
	if (boot.getExtHostBootStatus() === 'idle') {
		void boot.startExtHostBootstrap();
	}
	// info 竞速：引导状态到达 ready/failed（快路径）vs 兜底上限
	await new Promise<void>((resolve) => {
		const unsubscribe = boot.subscribeExtHostBootStatus(() => {
			const status = boot.getExtHostBootStatus();
			if (status === 'ready' || status === 'failed') {
				unsubscribe();
				resolve();
			}
		});
		// info 初始即终态时订阅回调不触发，读一次当前值
		const initial = boot.getExtHostBootStatus();
		if (initial === 'ready' || initial === 'failed') {
			unsubscribe();
			resolve();
		}
	});
	const runtime = await import('../../../../../agent-chat/src/extensions/extHostEntry');
	const initialStatus = boot.getExtHostBootStatus();
	// info ready 路径：官方 initialize 必已完成——立即放行（不依赖 settled 标记的一致性）
	if (initialStatus === 'ready' || runtime.isExtHostInitializeSuccessful()) {
		return true;
	}
	// info 底层 initialize 已失败落定：服务集合可能已冻结为空 override，绝不能再创建编辑器
	if (runtime.isExtHostInitializeSettled()) {
		return false;
	}
	// info failed（超时放弃）路径：轮询等官方 initialize 真正落定，落定前创建编辑器仍会抢跑
	while (Date.now() < deadline) {
		const status = boot.getExtHostBootStatus();
		if (status === 'ready' || runtime.isExtHostInitializeSuccessful()) {
			return true;
		}
		if (runtime.isExtHostInitializeSettled()) {
			return false;
		}
		await new Promise((resolve) => setTimeout(resolve, SETTLE_POLL_MS));
	}
	console.warn('[monaco-guard] 官方服务图终态等待超限，编辑器创建保持挂起');
	return false;
}

/**
 * 订阅服务图终态（轮询实现）：终态落定即回调 true 并结束订阅；等待上限内未落定回调 false。
 * 供组件挂载链使用（unmount 时释放订阅；超限后组件保持占位语义与 ensure 系列一致）。
 *
 * @param onReady 终态回调（整个生命周期恰回调一次）
 * @param timeoutMs 等待上限（毫秒）
 * @returns 释放订阅函数
 */
export function subscribeMonacoServiceGraphReady(
	onReady: (ok: boolean) => void,
	timeoutMs = DEFAULT_SETTLE_TIMEOUT_MS,
): () => void {
	let disposed = false;
	const deadline = Date.now() + timeoutMs;
	void (async () => {
		while (!disposed) {
			let ok = false;
			try {
				ok = await ensureMonacoServiceGraphReady(Math.max(1_000, deadline - Date.now()));
			} catch {
				ok = false;
			}
			if (disposed) {
				return;
			}
			if (ok) {
				onReady(true);
				return;
			}
			// info 官方初始化已失败落定：立即按失败收敛，不进入无意义的轮询/重试循环
			if (await isExtHostInitializeFailed()) {
				if (!disposed) {
					onReady(false);
				}
				return;
			}
			if (Date.now() >= deadline) {
				onReady(false);
				return;
			}
			// info 本轮等待超限但整体未到 deadline：继续下一轮等待（覆盖 failed 后 initialize 迟到落定）
		}
	})();
	return () => {
		disposed = true;
	};
}
