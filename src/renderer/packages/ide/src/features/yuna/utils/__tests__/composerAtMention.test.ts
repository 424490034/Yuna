/**
 * composerAtMention.test — @ 提及项构建契约测试
 *
 * 覆盖：静态提及项 / 电脑操作开关门控 / 提及文案与图标
 */
import {
	buildStaticAtMenuItems,
	filterAtMenuItems,
	getAtMentionRange,
} from '../composerAtMention';

describe('buildStaticAtMenuItems', () => {
	it('电脑操作开启时出现提及项', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: true,
		});
		const item = items.find((candidate) => candidate.id === 'computer');
		expect(item?.insertText).toBe('@电脑操作');
		expect(item?.icon).toBe('computer');
	});

	it('电脑操作关闭时不出现提及项', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
		});
		expect(items.find((candidate) => candidate.id === 'computer')).toBeUndefined();
	});

	it('既有静态项保持不变', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: false,
		});
		expect(items.map((item) => item.id)).toEqual(
			expect.arrayContaining(['branch', 'browser', 'files', 'knowledge', 'past-chats']),
		);
	});

	it('当前会话标题存在时追加会话项', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '本轮会话',
			workspaceOpen: true,
			computerEnabled: false,
		});
		const item = items.find((candidate) => candidate.id === 'current-thread');
		expect(item?.insertText).toBe('@Chat:本轮会话');
	});
});

describe('getAtMentionRange', () => {
	it('光标前最近的 @ 片段被识别', () => {
		expect(getAtMentionRange('hello @Bro', 10)).toEqual({ start: 6, query: 'Bro' });
	});

	it('无 @ 时返回空', () => {
		expect(getAtMentionRange('hello', 5)).toBeNull();
	});
});

describe('filterAtMenuItems', () => {
	it('按关键词过滤（命中插入文案）', () => {
		const items = buildStaticAtMenuItems({
			currentThreadTitle: '',
			workspaceOpen: true,
			computerEnabled: true,
		});
		const filtered = filterAtMenuItems(items, '电脑');
		expect(filtered).toHaveLength(1);
		expect(filtered[0].id).toBe('computer');
	});
});
