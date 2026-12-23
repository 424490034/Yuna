/**
 * @jest-environment jsdom
 */
import { emitExtRegisterProgress, isExtHostSurface, subscribeExtRegisterProgress } from '../../../../../../agent-chat/src/extensions/extHostNotify';

describe('isExtHostSurface', () => {
	it('编辑器布局窗口（surface=editor）判定为宿主窗口', () => {
		expect(isExtHostSurface('?yunaWinId=abc&surface=editor')).toBe(true);
	});

	it('agent 主窗口（无 surface 参数）判定为非宿主窗口', () => {
		// info 该判定是「设置页同步后不在当前窗口触发完整宿主初始化」的守卫依据
		expect(isExtHostSurface('?yunaWinId=abc')).toBe(false);
		expect(isExtHostSurface('')).toBe(false);
	});

	it('其他 surface 值不视为宿主窗口', () => {
		expect(isExtHostSurface('?surface=agent')).toBe(false);
		expect(isExtHostSurface('?surface=editor2')).toBe(false);
	});
});

describe('扩展加载进度发布/订阅', () => {
	it('订阅者可收到逐条进度，取消订阅后不再收到', () => {
		const seen: Array<{ done: number; total: number; id: string }> = [];
		const off = subscribeExtRegisterProgress((progress) => seen.push(progress));

		emitExtRegisterProgress({ done: 1, total: 2, id: 'a.a-ext' });
		off();
		emitExtRegisterProgress({ done: 2, total: 2, id: 'b.b-ext' });

		expect(seen).toEqual([{ done: 1, total: 2, id: 'a.a-ext' }]);
	});

	it('单个订阅者抛错不影响其余订阅者', () => {
		const seen: string[] = [];
		const offBad = subscribeExtRegisterProgress(() => {
			throw new Error('boom');
		});
		const offGood = subscribeExtRegisterProgress((progress) => seen.push(progress.id));

		emitExtRegisterProgress({ done: 1, total: 1, id: 'good.good-ext' });

		offBad();
		offGood();
		expect(seen).toEqual(['good.good-ext']);
	});
});
