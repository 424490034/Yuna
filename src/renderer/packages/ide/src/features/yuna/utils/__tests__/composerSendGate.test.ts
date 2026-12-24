/**
 * 输入区发送门控测试：会话模型覆盖可独立解锁发送；slash 采纳产生的命令片段视为非空内容。
 */
import type { ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';
import { isComposerSendable } from '../composerSendGate';

/** 命令片段（slash 采纳后的形态） */
const commandSegment: ComposerSegment = { id: 'seg-cmd', kind: 'command', command: 'compact' };

describe('isComposerSendable', () => {
	it('仅有会话模型覆盖且内容非空时可发送（全局默认短暂为空不影响）', () => {
		expect(
			isComposerSendable({ hasSelectedModel: false, threadModelId: 'ocm-demo', segments: [commandSegment] }),
		).toBe(true);
	});

	it('全局默认模型存在且内容非空时可发送', () => {
		expect(
			isComposerSendable({ hasSelectedModel: true, threadModelId: '', segments: [commandSegment] }),
		).toBe(true);
	});

	it('无任何模型来源时不可发送', () => {
		expect(
			isComposerSendable({ hasSelectedModel: false, threadModelId: '', segments: [commandSegment] }),
		).toBe(false);
	});

	it('内容为空时不可发送', () => {
		expect(
			isComposerSendable({ hasSelectedModel: true, threadModelId: '', segments: [] }),
		).toBe(false);
	});
});
