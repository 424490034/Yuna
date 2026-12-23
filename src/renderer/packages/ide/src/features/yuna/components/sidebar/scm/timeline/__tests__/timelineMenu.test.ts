/**
 * timelineMenu 测试：菜单项顺序与回调转发。
 */

import { createTranslate } from '../../../../../../../../../agent-chat/src/i18n';
import { buildTimelineMenuItems } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/timeline/timelineMenu';
import type { TimelineCommit } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/timeline/types';

const t = createTranslate('zh-CN');

/** 目标提交桩 */
const commit: TimelineCommit = { hash: 'abc1234567', author: 'tester', date: '2026-01-01T00:00:00Z', subject: '提交标题' };

describe('buildTimelineMenuItems', () => {
	it('按打开差异/比较/复制顺序构造菜单', () => {
		const items = buildTimelineMenuItems({
			t,
			commit,
			onOpenCommitDiff: jest.fn(),
			onCompareWithHead: jest.fn(),
			onCopy: jest.fn(),
		});

		expect(items.map((item) => item.key)).toEqual(['openDiff', 'compareHead', 'copyId', 'copyMessage']);
		expect(items.map((item) => item.label)).toEqual(['打开提交差异', '与当前版本比较', '复制提交 ID', '复制提交消息']);
		expect(items.find((item) => item.key === 'copyId')?.separatorBefore).toBe(true);
	});

	it('点击转发目标提交 hash 与消息', () => {
		const onOpenCommitDiff = jest.fn();
		const onCompareWithHead = jest.fn();
		const onCopy = jest.fn();
		const items = buildTimelineMenuItems({ t, commit, onOpenCommitDiff, onCompareWithHead, onCopy });

		items.find((item) => item.key === 'openDiff')?.onClick?.();
		items.find((item) => item.key === 'compareHead')?.onClick?.();
		items.find((item) => item.key === 'copyId')?.onClick?.();
		items.find((item) => item.key === 'copyMessage')?.onClick?.();

		expect(onOpenCommitDiff).toHaveBeenCalledWith('abc1234567');
		expect(onCompareWithHead).toHaveBeenCalledWith('abc1234567');
		expect(onCopy).toHaveBeenCalledWith('abc1234567');
		expect(onCopy).toHaveBeenCalledWith('提交标题');
	});
});
