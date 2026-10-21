/**
 * 预算裁剪工具保护回归
 *
 * 保护对象不是"所有文件读取"，而是「裁掉后会诱发重复生成/重复读取回路」的结果：
 * 内部引用读取（skill:// / local:// / artifact:// 等）被裁掉只会再生成一次；
 * 多模态图像结果被裁后完全不可重现。
 * 普通文件读取（可按需重读）不纳入保护，否则预算裁剪会失去主要裁剪目标。
 */
import {
  compactHistoryForSend,
  computeCompactTokenLimit,
  computeHistoryToolResultBudgetTokens,
} from '../chatContextCore';

/** 构造结构化 assistant 工具结果消息（_asyncAssistant v1 包络） */
function toolMsg(
  tool: string,
  args: Record<string, unknown>,
  body: string,
  seq: number,
): { role: 'assistant'; content: string } {
  return {
  	role: 'assistant',
  	content: JSON.stringify({
  		_asyncAssistant: 1,
  		v: 1,
  		parts: [
  			{ type: 'text', text: '读取结果' },
  			{
  				type: 'tool',
  				toolUseId: `call-${seq}`,
  				name: tool,
  				args,
  				success: true,
  				result: body,
  			},
  		],
  	}),
  };
}

const CONTEXT_WINDOW = 200_000;
const MAX_OUTPUT = 8_000;
/** 单条工具结果字符数（低于单条硬上限 30000，避免 L0 单条裁剪先改写内容，只让跨轮预算裁） */
const BIG_BODY_CHARS = 20_000;
/** 压缩区内工具结果条数（12 × 5000 token ≈ 60k token > 跨轮预算 30k，足以触发裁剪） */
const TOOL_RESULT_COUNT = 12;

/** 构造「用户起手 + N 条工具结果 + 用户收尾」的超限历史 */
function historyWithTools(
  firstTool: { tool: string; args: Record<string, unknown>; marker: string },
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const tools = [
  	toolMsg(firstTool.tool, firstTool.args, firstTool.marker.repeat(BIG_BODY_CHARS), 1),
  	...Array.from({ length: TOOL_RESULT_COUNT - 1 }, (_, i) =>
  		toolMsg('grep', { pattern: 'foo' }, 'Y'.repeat(BIG_BODY_CHARS), i + 2),
  	),
  ];
  return [
  	{ role: 'user', content: '开始' },
  	...tools,
  	{ role: 'user', content: '继续' },
  	{ role: 'assistant', content: '好' },
  ];
}

/** 统一压缩参数（与既有预算裁剪用例同口径） */
function trimOptions() {
  return {
  	tokenLimit: computeCompactTokenLimit(CONTEXT_WINDOW, MAX_OUTPUT),
  	recentKeep: 8,
  	toolResultBudgetTokens: computeHistoryToolResultBudgetTokens(CONTEXT_WINDOW, MAX_OUTPUT),
  	summaryText: null,
  	force: false,
  };
}

describe('预算裁剪工具保护', () => {
  it('内部引用读取结果不被裁剪（裁掉会诱发重复生成回路）', () => {
  	const history = historyWithTools({
  		tool: 'read_file',
  		args: { file_path: 'local://tool-results/out.txt' },
  		marker: 'X',
  	});

  	const result = compactHistoryForSend(history, trimOptions());

  	expect(result.level).toBe('budget');
  	// info 受保护结果原文保留
  	expect(result.items[1]?.content).toContain('XXXX');
  	// info 非保护结果照常裁剪
  	expect(result.items[2]?.content).not.toContain('YYYY');
  });

  it('普通文件读取结果仍可被裁剪（保护范围不扩散到全部 read_file）', () => {
  	const history = historyWithTools({
  		tool: 'read_file',
  		args: { file_path: 'd:/project/f1.ts' },
  		marker: 'X',
  	});

  	const result = compactHistoryForSend(history, trimOptions());

  	expect(result.level).toBe('budget');
  	// info 普通读取按最旧优先被裁掉
  	expect(result.items[1]?.content).not.toContain('XXXX');
  	expect(result.items[2]?.content).not.toContain('YYYY');
  });

  it('不可重现的多模态结果受保护（view_image）', () => {
  	const history = historyWithTools({
  		tool: 'view_image',
  		args: { path: 'd:/a.png' },
  		marker: 'Z',
  	});

  	const result = compactHistoryForSend(history, trimOptions());

  	expect(result.level).toBe('budget');
  	expect(result.items[1]?.content).toContain('ZZZZ');
  	expect(result.items[2]?.content).not.toContain('YYYY');
  });
});
