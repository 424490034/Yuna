// info 开机动画片库清单测试：id 唯一、默认片源有效、每条片源都有中英文显示名

import { BOOT_CLIPS, DEFAULT_CLIP_ID } from '../../../../../../agent-chat/src/bootAnims/bootClips';
import { messagesZhCN } from '../../../../../../agent-chat/src/i18n/messages.zh-CN';
import { messagesEn } from '../../../../../../agent-chat/src/i18n/messages.en';

/** 取片源在设置面板使用的 i18n key */
const clipLabelKey = (id: string): string => `settings.appearance.bootAnim.clip.${id}`;

describe('BOOT_CLIPS', () => {
	it('片源 id 唯一（id 用于偏好持久化，重复会导致选中项错位）', () => {
		const ids = BOOT_CLIPS.map((clip) => clip.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('默认片源存在于片库中', () => {
		expect(BOOT_CLIPS.some((clip) => clip.id === DEFAULT_CLIP_ID)).toBe(true);
	});

	it('每条片源都有非空视频地址', () => {
		for (const clip of BOOT_CLIPS) {
			expect(typeof clip.src).toBe('string');
			expect(clip.src.length).toBeGreaterThan(0);
		}
	});

	it('每条片源都有中英文显示名（缺失时设置面板会渲染原始 key）', () => {
		for (const clip of BOOT_CLIPS) {
			const key = clipLabelKey(clip.id);
			expect(messagesZhCN[key]).toBeTruthy();
			expect(messagesEn[key]).toBeTruthy();
		}
	});
});
