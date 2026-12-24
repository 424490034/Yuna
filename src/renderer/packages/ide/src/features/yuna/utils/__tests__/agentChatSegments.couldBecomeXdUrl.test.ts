/**
 * 流式防泄漏 couldBecomeXdUrl 测试（B）。
 *
 * 流式路径前缀仍可能成长为 xd:// 协议 URL 时，抑制该前缀被当作文件路径
 * 投影为 file_edit 卡（协议落定后再按设备卡呈现）。
 */
import { buildStreamingToolSegments, couldBecomeXdUrl } from '../../../../../../agent-chat/src/utils/agentChatSegments';

/** 最小 TFunction 替身（键缺失原样返回，与实现回退一致） */
const t = (key: string, vars?: Record<string, unknown>) => {
	let out = key;
	if (vars) {
		for (const [k, v] of Object.entries(vars)) {
			out = out.replaceAll(`{{${k}}}`, String(v));
		}
	}
	return out;
};

describe('couldBecomeXdUrl', () => {
	it('xd:// 前缀成长期命中', () => {
		expect(couldBecomeXdUrl('x')).toBe(true);
		expect(couldBecomeXdUrl('xd')).toBe(true);
		expect(couldBecomeXdUrl('xd:/')).toBe(true);
		expect(couldBecomeXdUrl('xd://mem')).toBe(true);
		expect(couldBecomeXdUrl('XD://M')).toBe(true);
	});

	it('非 xd:// 形态不命中', () => {
		expect(couldBecomeXdUrl('wr')).toBe(false);
		expect(couldBecomeXdUrl('src/a.ts')).toBe(false);
		expect(couldBecomeXdUrl('out://')).toBe(false);
		expect(couldBecomeXdUrl('local://x.md')).toBe(false);
	});
});

describe('流式文件卡投影抑制', () => {
	it('path 前缀正成长为 xd://：不产出 file_edit 段', () => {
		const segs = buildStreamingToolSegments(
			{ name: 'write', partialJson: '{"path":"xd:/', index: 0 },
			{ t },
		);
		expect(segs.some((seg) => seg.type === 'file_edit')).toBe(false);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(false);
	});

	it('path 已完整为 xd://：投影 tool_call 设备卡而非 file_edit', () => {
		const segs = buildStreamingToolSegments(
			{ name: 'write', partialJson: '{"path":"xd://memory_search","content":"{}"}', index: 0 },
			{ t },
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(true);
		expect(segs.some((seg) => seg.type === 'file_edit')).toBe(false);
	});

	it('普通文件流式写：file_edit 照常产出', () => {
		const segs = buildStreamingToolSegments(
			{ name: 'write', partialJson: '{"path":"src/a.ts","content":"const a = 1"}', index: 0 },
			{ t },
		);
		expect(segs.some((seg) => seg.type === 'file_edit')).toBe(true);
	});
});
