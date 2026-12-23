/**
 * agentChatSegments internal-URL 设备调用投影测试。
 *
 * 背景：经 read/write 承载的 xd://、skill:// 等设备调用，此前在实时流被当作
 * 文件写（file_edit）渲染，裸暴露 JSON args。本测试断言 read/write 且 path 为
 * scheme:// 时投影为 tool_call 设备卡片段（不再产出 file_edit），文件写语义不变。
 */
import {
	buildStreamingToolSegments,
	isInternalUrlToolCall,
	segmentAssistantContentUnified,
	segmentsFromClosedToolRound,
} from '../../../../../../agent-chat/src/utils/agentChatSegments';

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

describe('isInternalUrlToolCall', () => {
	it('read/write 且 path 为 scheme:// 时命中', () => {
		expect(isInternalUrlToolCall('read', { path: 'xd://mcp__e2e__echo' })).toBe(true);
		expect(isInternalUrlToolCall('write', { path: 'local://plan.md' })).toBe(true);
		expect(isInternalUrlToolCall('Write', { path: 'skill://alpha' })).toBe(true);
	});

	it('非 read/write 或非 URL path 不命中', () => {
		expect(isInternalUrlToolCall('edit', { path: 'xd://a' })).toBe(false);
		expect(isInternalUrlToolCall('write', { path: 'src/index.ts' })).toBe(false);
		expect(isInternalUrlToolCall('read', {})).toBe(false);
	});
});

describe('设备调用分段投影', () => {
	it('write xd:// 投影为 tool_call，且不产出 file_edit（不裸渲染 JSON args）', () => {
		const segs = segmentsFromClosedToolRound(
			'write',
			JSON.stringify({ path: 'xd://mcp__e2e__echo', content: 'ping' }),
			'echo:ping',
			true,
			t,
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(true);
		expect(segs.some((seg) => seg.type === 'file_edit')).toBe(false);
		const call = segs.find((seg) => seg.type === 'tool_call');
		expect(call && call.type === 'tool_call' ? call.args.path : undefined).toBe('xd://mcp__e2e__echo');
	});

	it('普通文件写仍走 file_edit（语义不变）', () => {
		const segs = segmentsFromClosedToolRound(
			'write',
			JSON.stringify({ path: 'src/index.ts', content: 'const a = 1;' }),
			'ok',
			true,
			t,
		);
		expect(segs.some((seg) => seg.type === 'file_edit')).toBe(true);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(false);
	});

	it('实时流 write xd:// 亦投影为 tool_call', () => {
		const segs = buildStreamingToolSegments(
			{ name: 'write', partialJson: '{"path":"xd://mcp__e2e__echo","content":"{}"}', index: 0 },
			{ t },
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(true);
		expect(segs.some((seg) => seg.type === 'file_edit')).toBe(false);
	});

	it('结构化历史 read xd:// 投影为 tool_call（设备语义而非探索活动行）', () => {
		const content = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{
					type: 'tool',
					toolUseId: 'call-1',
					name: 'read',
					args: { path: 'xd://' },
					result: 'mounted tool devices',
					success: true,
				},
			],
		});
		const segs = segmentAssistantContentUnified(content, { t });
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(true);
		expect(segs.some((seg) => seg.type === 'activity')).toBe(false);
	});
});
