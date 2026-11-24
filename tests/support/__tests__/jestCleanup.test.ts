/**
 * 测试资源清理工具自检：计时器、服务端、监听器、订阅与消息通道。
 */
import {
	cleanupTestResources,
	closeTestMessageChannels,
	trackTestDisposable,
	trackTestInterval,
	trackTestServer,
	trackTestTimer,
	trackTestWatcher,
} from '../jestCleanup';

/** 测试环境消息通道清理入口 */
interface MessageChannelGlobals {
	/** polyfill 暴露的通道关闭函数 */
	__yunaCloseTestMessageChannels?: () => void;
}

afterEach(async () => {
	await cleanupTestResources();
	jest.useRealTimers();
});

describe('jestCleanup', () => {
	it('清理已登记的间隔与延时计时器', async () => {
		jest.useFakeTimers();
		trackTestInterval(setInterval(() => undefined, 1000));
		trackTestTimer(setTimeout(() => undefined, 1000));
		expect(jest.getTimerCount()).toBe(2);
		await cleanupTestResources();
		expect(jest.getTimerCount()).toBe(0);
	});

	it('关闭服务端并断开活动连接', async () => {
		/** 服务端关闭记录 */
		const close = jest.fn((callback?: (error?: Error) => void) => {
			callback?.();
		});
		/** 活动连接断开记录 */
		const closeAllConnections = jest.fn();
		trackTestServer({ close, closeAllConnections });
		await cleanupTestResources();
		expect(close).toHaveBeenCalledTimes(1);
		expect(closeAllConnections).toHaveBeenCalledTimes(1);
	});

	it('关闭监听器', async () => {
		/** 监听器关闭记录 */
		const close = jest.fn();
		trackTestWatcher({ close });
		await cleanupTestResources();
		expect(close).toHaveBeenCalledTimes(1);
	});

	it('按登记逆序释放订阅并等待异步释放完成', async () => {
		/** 释放顺序记录 */
		const order: string[] = [];
		trackTestDisposable({
			dispose: () => {
				order.push('first');
			},
		});
		trackTestDisposable({
			close: () => {
				order.push('second');
			},
		});
		trackTestDisposable({
			unsubscribe: () => {
				order.push('third');
			},
		});
		await cleanupTestResources();
		expect(order).toEqual(['third', 'second', 'first']);
	});

	it('调用测试环境消息通道清理入口', () => {
		/** 承载清理入口的全局对象 */
		const scope = globalThis as typeof globalThis & MessageChannelGlobals;
		/** 通道关闭记录 */
		const close = jest.fn();
		scope.__yunaCloseTestMessageChannels = close;
		closeTestMessageChannels();
		expect(close).toHaveBeenCalledTimes(1);
		delete scope.__yunaCloseTestMessageChannels;
	});
});
