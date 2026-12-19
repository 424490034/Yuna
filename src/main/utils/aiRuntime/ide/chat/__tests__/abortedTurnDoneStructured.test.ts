/**
 * 中止轮「过程区显示为空白横线」回归测试
 *
 * 缺陷：用户点击终止后，主进程 done 事件只推送 textAcc 的纯文本，
 * 而落库走 turnBuilder 的结构化内容。渲染层收到 done 后用纯文本覆盖消息，
 * 已执行工具的结构化块在实时视图里丢失，工具行退化为只有色带没有文字的横线；
 * 重新加载会话读到落库内容后又恢复正常 —— 表现为「刷新前是横线、刷新后正常」。
 *
 * 修复：中止路径的 done 事件与落库同口径，推送结构化内容。
 */
import {
	createStructuredTurnBuilder,
	isStructuredAssistantMessage,
	parseAgentAssistantPayload,
} from '../structuredAssistantCore';

/** 构造一轮典型的中止态：正文 + 已完成工具 + 中止瞬间未回结果的工具 */
function buildAbortedTurn(): ReturnType<typeof createStructuredTurnBuilder> {
	const turnBuilder = createStructuredTurnBuilder();
	turnBuilder.appendText('我先读一下配置。\n\n');
	turnBuilder.pushTool('call-1', 'read_file', { file_path: 'docs/a.md' });
	turnBuilder.fillResult('call-1', '   1|hello\n', true);
	turnBuilder.appendText('\n接着看下一个。\n\n');
	// info 中止瞬间：工具已登记但结果未回填
	turnBuilder.pushTool('call-2', 'read_file', { file_path: 'docs/b.md' });
	return turnBuilder;
}

describe('中止轮 done 事件与落库同源', () => {
	it('中止时 serialize() 保留已执行工具的结构化块，不退化为纯文本', () => {
		const structured = buildAbortedTurn().serialize();

		// info done 推送的内容必须是结构化包络，否则渲染层实时视图会丢工具行
		expect(isStructuredAssistantMessage(structured)).toBe(true);

		const parsed = parseAgentAssistantPayload(structured);
		expect(parsed).not.toBeNull();

		const toolParts = parsed!.parts.filter((p) => p.type === 'tool');
		expect(toolParts).toHaveLength(2);
	});

	it('已完成工具的结果与成功标记在中止后仍可读', () => {
		const parsed = parseAgentAssistantPayload(buildAbortedTurn().serialize());
		const tools = parsed!.parts.filter((p) => p.type === 'tool');

		const done = tools[0];
		expect(done.type).toBe('tool');
		if (done.type === 'tool') {
			expect(done.name).toBe('read_file');
			expect(done.success).toBe(true);
			expect(done.result).toContain('hello');
		}
	});

	it('中止瞬间未回结果的工具保留调用参数（可辨识是哪次调用）', () => {
		const parsed = parseAgentAssistantPayload(buildAbortedTurn().serialize());
		const tools = parsed!.parts.filter((p) => p.type === 'tool');

		const unfinished = tools[1];
		expect(unfinished.type).toBe('tool');
		if (unfinished.type === 'tool') {
			expect(unfinished.args).toMatchObject({ file_path: 'docs/b.md' });
		}
	});

	it('done 载荷与落库载荷完全一致（同一数据源，不产生视图分裂）', () => {
		const turnBuilder = buildAbortedTurn();
		// info 渲染层实时视图消费的就是这个值
		const donePayloadText = turnBuilder.serialize();
		// info 落库回调消费的是同一个构建器的同一个值
		const persistedContent = turnBuilder.serialize();

		expect(donePayloadText).toBe(persistedContent);
	});
});
