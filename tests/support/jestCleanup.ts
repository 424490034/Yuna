/**
 * 测试资源清理工具
 *
 * 口径：
 * - 只清理显式登记的资源，不触碰未登记的应用资源；
 * - 每类资源独立容错，单个关闭失败不影响其余资源；
 * - 消息通道仅清理测试环境 polyfill 创建的实例。
 */

/** 计时器句柄 */
type TestTimerHandle = ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>;

/** 可关闭测试服务端（HTTP/TCP/WebSocket 等） */
export interface TestServerLike {
	/** 关闭监听 */
	close(callback?: (error?: Error) => void): unknown;
	/** 立即断开活动连接（Node 18+） */
	closeAllConnections?: () => void;
}

/** 可关闭测试监听器 */
export interface TestWatcherLike {
	/** 停止监听 */
	close(): unknown;
}

/** 可释放测试资源 */
export interface TestDisposableLike {
	/** 资源释放方法 */
	dispose?: () => void;
	/** 资源关闭方法 */
	close?: () => unknown;
	/** 取消订阅方法 */
	unsubscribe?: () => void;
}

/** 测试环境消息通道清理入口 */
interface TestMessageChannelGlobals {
	/** polyfill 暴露的通道关闭函数 */
	__yunaCloseTestMessageChannels?: () => void;
}

/** 已登记计时器集合 */
const timers = new Set<TestTimerHandle>();

/** 已登记服务端集合 */
const servers = new Set<TestServerLike>();

/** 已登记监听器集合 */
const watchers = new Set<TestWatcherLike>();

/** 已登记可释放资源集合 */
const disposables = new Set<TestDisposableLike>();

/** 服务端关闭等待上限（毫秒） */
const SERVER_CLOSE_TIMEOUT_MS = 1000;

/** 清理是否已安装 */
let cleanupInstalled = false;

/** 登记需要清理的定时器 */
export function trackTestTimer(handle: TestTimerHandle): TestTimerHandle {
	timers.add(handle);
	return handle;
}

/** 登记需要清理的间隔计时器 */
export function trackTestInterval(handle: TestTimerHandle): TestTimerHandle {
	timers.add(handle);
	return handle;
}

/** 登记需要关闭的服务端 */
export function trackTestServer(server: TestServerLike): TestServerLike {
	servers.add(server);
	return server;
}

/** 登记需要关闭的文件/目录监听器 */
export function trackTestWatcher(watcher: TestWatcherLike): TestWatcherLike {
	watchers.add(watcher);
	return watcher;
}

/** 登记需要释放的订阅或句柄 */
export function trackTestDisposable(resource: TestDisposableLike): TestDisposableLike {
	disposables.add(resource);
	return resource;
}

/** 判断是否为 thenable */
function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
	return typeof value === 'object' && value !== null && typeof (value as PromiseLike<unknown>).then === 'function';
}

/** 关闭单个服务端并限制等待时间 */
async function closeServer(server: TestServerLike): Promise<void> {
	await new Promise<void>((resolve) => {
		/** 防止回调与超时重复结算 */
		let settled = false;
		/** 结算关闭等待 */
		const finish = (): void => {
			if (settled) {
				return;
			}
			settled = true;
			resolve();
		};
		/** 兜底超时，避免异常服务端卡住清理 */
		const timer = setTimeout(finish, SERVER_CLOSE_TIMEOUT_MS);
		// info 兜底计时器不参与事件循环保活
		(timer as unknown as { unref?: () => void }).unref?.();
		try {
			server.close(() => {
				clearTimeout(timer);
				finish();
			});
			server.closeAllConnections?.();
		} catch {
			clearTimeout(timer);
			finish();
		}
	});
}

/** 释放单个订阅或句柄 */
async function disposeResource(resource: TestDisposableLike): Promise<void> {
	try {
		/** 释放结果，支持异步关闭 */
		let result: unknown;
		if (resource.dispose) {
			result = resource.dispose();
		} else if (resource.close) {
			result = resource.close();
		} else if (resource.unsubscribe) {
			resource.unsubscribe();
		}
		if (isPromiseLike(result)) {
			await result;
		}
	} catch {
		// info 释放失败不阻断其他资源清理
	}
}

/** 清理全部已登记资源 */
export async function cleanupTestResources(): Promise<void> {
	/** 取出并清空计时器，避免重复清理 */
	const pendingTimers = Array.from(timers);
	timers.clear();
	for (const handle of pendingTimers) {
		try {
			clearInterval(handle as ReturnType<typeof setInterval>);
		} catch {
			// info 已失效计时器忽略
		}
		try {
			clearTimeout(handle as ReturnType<typeof setTimeout>);
		} catch {
			// info 已失效计时器忽略
		}
	}

	/** 取出并清空服务端 */
	const pendingServers = Array.from(servers);
	servers.clear();
	for (const server of pendingServers) {
		await closeServer(server);
	}

	/** 取出并清空监听器 */
	const pendingWatchers = Array.from(watchers);
	watchers.clear();
	for (const watcher of pendingWatchers) {
		try {
			/** 监听器关闭结果，支持异步关闭 */
			const result = watcher.close();
			if (isPromiseLike(result)) {
				await result;
			}
		} catch {
			// info 监听器关闭失败不阻断其他资源清理
		}
	}

	/** 按登记逆序释放订阅，先解绑后关句柄 */
	const pendingDisposables = Array.from(disposables).reverse();
	disposables.clear();
	for (const resource of pendingDisposables) {
		await disposeResource(resource);
	}
}

/** 关闭测试环境 polyfill 创建的消息通道 */
export function closeTestMessageChannels(): void {
	/** 携带 polyfill 清理入口的全局对象 */
	const scope = globalThis as typeof globalThis & TestMessageChannelGlobals;
	scope.__yunaCloseTestMessageChannels?.();
}

/** 安装当前测试文件的自动清理钩子 */
export function installTestCleanup(): void {
	if (cleanupInstalled) {
		return;
	}
	cleanupInstalled = true;
	afterEach(async () => {
		await cleanupTestResources();
	});
	afterAll(async () => {
		await cleanupTestResources();
		closeTestMessageChannels();
	});
}
