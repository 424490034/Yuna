// info 来源订阅源单测：白名单汇总、健康映射、失败保留旧值、并发刷新合并

import { allowedUserIdsOf, createSourcesFeed, summarizeSources, type SourceChannel } from './sourcesFeed';

/** 组装一条渠道 */
function channelOf(overrides: Partial<SourceChannel> = {}): SourceChannel {
	return { id: 'ch-1', type: 'feishu', name: '研发群', isActive: true, ...overrides };
}

describe('allowedUserIdsOf', () => {
	it('从渠道配置读取字符串白名单并丢弃空项', () => {
		expect(
			allowedUserIdsOf(channelOf({ config: { allowed_user_ids: ['u-1', '', '  ', 'u-2'] } })),
		).toEqual(['u-1', 'u-2']);
	});

	it('配置缺失或类型不对时返回空数组', () => {
		expect(allowedUserIdsOf(channelOf())).toEqual([]);
		expect(allowedUserIdsOf(channelOf({ config: { allowed_user_ids: 'u-1' } }))).toEqual([]);
		expect(allowedUserIdsOf(channelOf({ config: { allowed_user_ids: [1, 2] } }))).toEqual([]);
	});
});

describe('summarizeSources', () => {
	it('启用且无错误为 ready，启用带错误为 error', () => {
		const summary = summarizeSources([
			channelOf({ id: 'a' }),
			channelOf({ id: 'b', lastError: ' socket closed ' }),
			channelOf({ id: 'c', isActive: false }),
		]);
		expect(summary.sources).toEqual([
			{ id: 'a', title: '研发群', enabled: true, state: 'ready' },
			{ id: 'b', title: '研发群', enabled: true, state: 'error', detail: 'socket closed' },
			{ id: 'c', title: '研发群', enabled: false, state: 'starting' },
		]);
	});

	it('只有启用来源的白名单才算「有人被允许」', () => {
		expect(
			summarizeSources([
				channelOf({ id: 'off', isActive: false, config: { allowed_user_ids: ['u-1'] } }),
			]).anyoneAllowed,
		).toBe(false);
		expect(
			summarizeSources([channelOf({ id: 'on', config: { allowed_user_ids: ['u-1'] } })])
				.anyoneAllowed,
		).toBe(true);
	});

	it('没有名字时标题回落 id', () => {
		expect(summarizeSources([channelOf({ id: 'ch-x', name: undefined })]).sources[0].title).toBe('ch-x');
	});

	it('空渠道列表得到空摘要', () => {
		expect(summarizeSources([])).toEqual({ sources: [], anyoneAllowed: false });
	});
});

describe('createSourcesFeed', () => {
	it('未刷新时为空摘要', () => {
		const feed = createSourcesFeed({ load: async () => [] });
		expect(feed.current()).toEqual({ sources: [], anyoneAllowed: false });
	});

	it('刷新后缓存生效', async () => {
		const feed = createSourcesFeed({
			load: async () => [channelOf({ config: { allowed_user_ids: ['u-1'] } })],
		});
		const summary = await feed.refresh();
		expect(summary.sources).toHaveLength(1);
		expect(feed.current().anyoneAllowed).toBe(true);
	});

	it('读取失败时保留上一次成功的摘要', async () => {
		let fail = false;
		const feed = createSourcesFeed({
			load: async () => {
				if (fail) {
					throw new Error('data layer down');
				}
				return [channelOf()];
			},
		});
		await feed.refresh();
		fail = true;
		const kept = await feed.refresh();
		expect(kept.sources).toHaveLength(1);
		expect(feed.current().sources).toHaveLength(1);
	});

	it('并发刷新合并为一次加载', async () => {
		let calls = 0;
		const feed = createSourcesFeed({
			load: async () => {
				calls += 1;
				return [channelOf()];
			},
		});
		await Promise.all([feed.refresh(), feed.refresh(), feed.refresh()]);
		expect(calls).toBe(1);
	});
});
