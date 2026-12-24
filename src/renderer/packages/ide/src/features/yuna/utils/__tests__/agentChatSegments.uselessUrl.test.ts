/**
 * useless URL 写工具卡抑制测试（A）。
 *
 * 字段流事实：主进程 reply 档写（out://）成功后回复正文经线程注入缝转为
 * assistant 文本；工具结果回执固定为 'Shown to the user.'（useless 标记本身
 * 不在 chatRpc 载荷上）。渲染层据此抑制工具卡，形成「只有散文、无卡片」。
 */
import {
	buildStreamingToolSegments,
	isUselessUrlWriteToolCall,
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

describe('isUselessUrlWriteToolCall', () => {
	it('out:// 写 + 成功回执命中', () => {
		expect(isUselessUrlWriteToolCall('write', { path: 'out://' }, 'Shown to the user.')).toBe(true);
		expect(isUselessUrlWriteToolCall('Write', { path: 'out://' }, 'Shown to the user.')).toBe(true);
	});

	it('流式未落定（result 缺省）按 out:// path 命中', () => {
		expect(isUselessUrlWriteToolCall('write', { path: 'out://' }, undefined)).toBe(true);
		expect(isUselessUrlWriteToolCall('write', { path: 'local://x.md' }, undefined)).toBe(false);
	});

	it('非 write、非 URL path、非回执结果不命中', () => {
		expect(isUselessUrlWriteToolCall('read', { path: 'out://' }, 'Shown to the user.')).toBe(false);
		expect(isUselessUrlWriteToolCall('write', { path: 'src/a.ts' }, 'Shown to the user.')).toBe(false);
		expect(isUselessUrlWriteToolCall('write', { path: 'out://' }, 'error: out:// is off')).toBe(false);
		expect(isUselessUrlWriteToolCall('write', { path: 'xd://dev' }, 'Shown to the user.')).toBe(false);
	});
});

describe('useless 写不产出工具卡（回放路径）', () => {
	it('闭合轮次 out:// 写 + 成功回执：无 tool_call / file_edit 段', () => {
		const segs = segmentsFromClosedToolRound(
			'write',
			JSON.stringify({ path: 'out://', content: '**回合中回复**' }),
			'Shown to the user.',
			true,
			t,
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(false);
		expect(segs.some((seg) => seg.type === 'file_edit')).toBe(false);
	});

	it('闭合轮次 out:// 写失败：照常出卡（失败可见）', () => {
		const segs = segmentsFromClosedToolRound(
			'write',
			JSON.stringify({ path: 'out://', content: 'x' }),
			'error: out:// is off in this session',
			false,
			t,
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(true);
	});

	it('结构化回放：assistant 正文正常渲染、useless 写无卡', () => {
		const content = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'text', text: '回合中回复 **正文**' },
				{
					type: 'tool',
					toolUseId: 'call-1',
					name: 'write',
					args: { path: 'out://', content: '回合中回复 **正文**' },
					result: 'Shown to the user.',
					success: true,
				},
			],
		});
		const segs = segmentAssistantContentUnified(content, { t });
		expect(segs.some((seg) => seg.type === 'markdown')).toBe(true);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(false);
	});

	it('XML 回放：useless 写无卡，前后散文正常分段', () => {
		const content =
			'回复开头\n' +
			'\n<tool_call tool="write">{"path":"out://","content":"x"}</tool_call>\n' +
			'<tool_result tool="write" success="true">Shown to the user.</tool_result>\n' +
			'回复结尾';
		const segs = segmentAssistantContentUnified(content, { t });
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(false);
		const texts = segs
			.filter((seg): seg is { type: 'markdown'; text: string } => seg.type === 'markdown')
			.map((seg) => seg.text)
			.join('\n');
		expect(texts).toContain('回复开头');
		expect(texts).toContain('回复结尾');
	});
});

describe('useless 写不产出工具卡（流式路径）', () => {
	it('流式预览 out:// 写：不产出 tool_call 段', () => {
		const segs = buildStreamingToolSegments(
			{ name: 'write', partialJson: '{"path":"out://","content":"**回复**"}', index: 0 },
			{ t },
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(false);
	});

	it('流式预览 xd:// 写：照常投影 tool_call 卡', () => {
		const segs = buildStreamingToolSegments(
			{ name: 'write', partialJson: '{"path":"xd://mcp__e2e__echo","content":"{}"}', index: 0 },
			{ t },
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(true);
	});
});

describe('普通写照常出卡（不误伤）', () => {
	it('闭合轮次 local:// 写：出 tool_call 卡', () => {
		const segs = segmentsFromClosedToolRound(
			'write',
			JSON.stringify({ path: 'local://plan.md', content: '# 计划' }),
			'Successfully wrote 5 bytes',
			true,
			t,
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(true);
	});

	it('闭合轮次普通文件写：照常出 file_edit', () => {
		const segs = segmentsFromClosedToolRound(
			'write',
			JSON.stringify({ path: 'src/index.ts', content: 'const a = 1;' }),
			'ok',
			true,
			t,
		);
		expect(segs.some((seg) => seg.type === 'file_edit')).toBe(true);
	});

	it('闭合轮次 xd:// 设备写：照常出 tool_call 卡', () => {
		const segs = segmentsFromClosedToolRound(
			'write',
			JSON.stringify({ path: 'xd://memory_search', content: '{"q":"a"}' }),
			'search result',
			true,
			t,
		);
		expect(segs.some((seg) => seg.type === 'tool_call')).toBe(true);
	});
});
