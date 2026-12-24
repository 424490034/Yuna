/**
 * 块级增量段列表测试：未变块段引用复用、变化块重算、引用变化全量重建。
 */
import { applyLiveAgentChatPayload, createEmptyLiveAgentBlocks } from '../../../../../../agent-chat/src/utils/liveAgentBlocks';
import { liveBlocksToAssistantSegmentsIncremental } from '../liveAgentSegmentList';

/** 最小 TFunction 替身（段生成只按 key 取文案） */
const defaultT = ((key: string) => key) as never;

/** 顺序应用 payload 构造块状态 */
function feed(payloads: Parameters<typeof applyLiveAgentChatPayload>[1][]) {
	let st = createEmptyLiveAgentBlocks();
	for (const p of payloads) st = applyLiveAgentChatPayload(st, p);
	return st;
}

describe('liveBlocksToAssistantSegmentsIncremental', () => {
	it('无变化帧返回上次数组引用（下游 memo 短路）', () => {
		const st1 = feed([{ type: 'delta', text: 'Hello' }]);
		const segs1 = liveBlocksToAssistantSegmentsIncremental(st1, defaultT);
		const segs2 = liveBlocksToAssistantSegmentsIncremental(st1, defaultT);
		expect(segs2).toBe(segs1);
	});

	it('delta 追加帧只替换变化块段，其余段引用保持', () => {
		const st1 = feed([{ type: 'delta', text: 'Hello' }]);
		const segs1 = liveBlocksToAssistantSegmentsIncremental(st1, defaultT);
		const st2 = applyLiveAgentChatPayload(st1, { type: 'delta', text: ' world' });
		const segs2 = liveBlocksToAssistantSegmentsIncremental(st2, defaultT);
		// 唯一块变化 → 输出数组新建，长度一致
		expect(segs2).not.toBe(segs1);
		expect(segs2.length).toBe(segs1.length);
	});

	it('追加新块时旧块段引用复用', () => {
		const st1 = feed([{ type: 'delta', text: '文本' }]);
		const segs1 = liveBlocksToAssistantSegmentsIncremental(st1, defaultT);
		const st2 = applyLiveAgentChatPayload(st1, { type: 'tool_call', name: 'run_command', args: '{}', toolCallId: 't1' });
		const segs2 = liveBlocksToAssistantSegmentsIncremental(st2, defaultT);
		// 文本块段（含 finalize 合并后至少 1 段）引用必须保留
		expect(segs2.length).toBeGreaterThan(segs1.length);
		for (let i = 0; i < segs1.length; i++) {
			expect(segs2[i]).toBe(segs1[i]);
		}
	});

	it('语言切换全量重建（不复用旧语言段）', () => {
		const st = feed([{ type: 'delta', text: 'Hi' }]);
		const en = liveBlocksToAssistantSegmentsIncremental(st, ((k: string) => `en:${k}`) as never);
		const zh = liveBlocksToAssistantSegmentsIncremental(st, ((k: string) => `zh:${k}`) as never);
		// 输出数组必须新建（段内容随语言变化）
		expect(zh).not.toBe(en);
	});
});
