import {
	computeNetAnnouncement,
	mountNoticeContentKey,
	mergeMountDeltas,
	renderMountNotice,
	seedAnnouncedFromHistory,
	MOUNT_NOTICE_INJECTION_GUARD,
	type XdevMountDelta,
} from './ideXdevMountNoticeCore';

describe('挂载 notice 四件套', () => {
	it('对冲合并：挂载→卸载互相取消，抵消为空归 null', () => {
		const first = mergeMountDeltas(null, { added: ['a', 'b'], removed: [] });
		expect(first).toEqual({ added: ['a', 'b'], removed: [] });
		// info a 挂了又卸：对冲抵消；c 新挂
		const second = mergeMountDeltas(first, { added: ['c'], removed: ['a'] });
		expect(second).toEqual({ added: ['b', 'c'], removed: [] });
		// info 全抵消 → null
		const third = mergeMountDeltas(second, { added: [], removed: ['b', 'c'] });
		expect(third).toBeNull();
	});

	it('净公告：base 目录已认领的 added 不再公告', () => {
		const net = computeNetAnnouncement(
			{ added: ['a', 'b'], removed: ['c'] },
			new Set(['c']),
			new Set(['a']),
		);
		// info a 已在 base 目录（首轮已见）不公告；c 已公告过 → 移除需公告
		expect(net).toEqual({ added: ['b'], removed: ['c'] });
		// info 全部已认领 → null
		const allClaimed = computeNetAnnouncement(
			{ added: ['a'], removed: [] },
			new Set(),
			new Set(['a']),
		);
		expect(allClaimed).toBeNull();
	});

	it('notice 渲染：防注入行恒在 + added/removed 行 + docs 搭车', () => {
		const notice = renderMountNotice({ added: ['x', 'y'], removed: ['z'] }, (names) =>
			names.map((name) => `## ${name}\n文档正文`).join('\n\n'),
		);
		expect(notice).toContain(MOUNT_NOTICE_INJECTION_GUARD);
		expect(notice).toContain('新挂载：xd://x, xd://y');
		expect(notice).toContain('已卸载：xd://z');
		expect(notice).toContain('## x');
		// info removed 不携带 docs
		expect(notice).not.toContain('## z');
	});

	it('contentKey：稳定指纹；内容变更即变', () => {
		const key1 = mountNoticeContentKey('notice A');
		expect(key1).toBe(mountNoticeContentKey('notice A'));
		expect(key1).not.toBe(mountNoticeContentKey('notice B'));
		expect(key1).toMatch(/^xdev-notice-[0-9a-f]+$/);
	});

	it('resume 重播种：新格式回放 + 旧格式兼容 + removed 剔除', () => {
		const announced = seedAnnouncedFromHistory([
			'[xd 设备挂载变化]\n新挂载：xd://a, xd://b\n已卸载：xd://c',
			'mounted: d, e\nunmounted: b',
		]);
		// info a 收录；b 被 unmounted 剔除；c 先卸后无挂载不在列；d/e 收录
		expect(announced.has('a')).toBe(true);
		expect(announced.has('b')).toBe(false);
		expect(announced.has('c')).toBe(false);
		expect(announced.has('d')).toBe(true);
		expect(announced.has('e')).toBe(true);
	});

	it('净公告与重播种联动：重播种后不再重复公告', () => {
		const announced = seedAnnouncedFromHistory(['新挂载：xd://legacy']);
		const net = computeNetAnnouncement({ added: ['legacy', 'fresh'], removed: [] }, announced, new Set());
		expect(net).toEqual({ added: ['fresh'], removed: [] });
		void ({} as XdevMountDelta);
	});
});
