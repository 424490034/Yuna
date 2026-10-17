import {
	consumeXdevMountNotice,
	seedXdevAnnouncementsFromHistory,
	trackXdevMountDelta,
	clearThreadNoticeState,
	buildIdeXdevRuntime,
	registerThreadXdevRuntime,
} from './ideXdevRuntimeCore';
import type { IdeToolEntryLike } from './ideXdevMountPlanCore';

/** 构建挂载工具集 */
function makeTools(names: string[]): Record<string, unknown> {
	const entry = (): IdeToolEntryLike => ({ description: '设备', execute: async () => 'ok' });
	const tools: Record<string, unknown> = { read: entry(), write: entry() };
	for (const name of names) tools[name] = entry();
	return tools;
}

describe('挂载 notice 状态机接线', () => {
	afterEach(() => {
		clearThreadNoticeState('t-notice');
		clearThreadNoticeState('t-seed');
	});

	it('首轮 base 认领不公告；次轮新增公告一次且只一次', () => {
		// info 首轮：a 挂载且进 base catalog（不公告）
		registerThreadXdevRuntime('t-notice', buildIdeXdevRuntime(makeTools(['a']), { threadId: 't-notice' })!);
		expect(consumeXdevMountNotice('t-notice')).toBeNull();
		// info 次轮：b 新挂载（未在 base 目录）→ 公告
		trackXdevMountDelta('t-notice', new Set(['a', 'b']), new Set());
		registerThreadXdevRuntime('t-notice', buildIdeXdevRuntime(makeTools(['a', 'b']), { threadId: 't-notice' })!);
		trackXdevMountDelta('t-notice', new Set(['a', 'b']), new Set());
		const notice = consumeXdevMountNotice('t-notice');
		expect(notice).toContain('新挂载：xd://b');
		// info 二次消费为空（一次性）
		expect(consumeXdevMountNotice('t-notice')).toBeNull();
		// info 同集合再装配不重复公告（净变化为空）
		trackXdevMountDelta('t-notice', new Set(['a', 'b']), new Set());
		expect(consumeXdevMountNotice('t-notice')).toBeNull();
	});

	it('对冲：挂载→卸载互相取消（无公告）', () => {
		registerThreadXdevRuntime('t-notice', buildIdeXdevRuntime(makeTools([]), { threadId: 't-notice' })!);
		consumeXdevMountNotice('t-notice');
		trackXdevMountDelta('t-notice', new Set(['x']), new Set());
		trackXdevMountDelta('t-notice', new Set(), new Set());
		expect(consumeXdevMountNotice('t-notice')).toBeNull();
	});

	it('重播种：历史已公告者不重复公告', () => {
		seedXdevAnnouncementsFromHistory('t-seed', ['新挂载：xd://legacy']);
		registerThreadXdevRuntime('t-seed', buildIdeXdevRuntime(makeTools(['legacy']), { threadId: 't-seed' })!);
		trackXdevMountDelta('t-seed', new Set(['legacy']), new Set());
		expect(consumeXdevMountNotice('t-seed')).toBeNull();
	});

	it('无 threadId 时静默（零副作用）', () => {
		expect(() => trackXdevMountDelta(undefined, new Set(['a']), new Set())).not.toThrow();
		expect(consumeXdevMountNotice(undefined)).toBeNull();
	});
});