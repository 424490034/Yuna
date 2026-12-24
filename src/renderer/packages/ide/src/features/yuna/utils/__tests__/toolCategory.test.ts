/**
 * 工具类别映射与工具卡状态点解析测试。
 * 覆盖：各类别命中、未知工具回退、命名空间写法、状态三态与优先级。
 */
import { resolveToolCategory, type ToolCategory } from '../../../../../../agent-chat/src/utils/toolCategory';
import {
	resolveToolCardStatus,
	toolCardStatusLabelKey,
	toolCardStatusModifier,
} from '../../../../../../agent-chat/src/utils/toolCardStatus';

describe('resolveToolCategory 工具类别映射', () => {
	/** 常见工具名到类别的期望映射 */
	const cases: Array<[string, ToolCategory]> = [
		['Bash', 'shell'],
		['execute_command', 'shell'],
		['terminal', 'shell'],
		['Read', 'read'],
		['read_file', 'read'],
		['Write', 'edit'],
		['str_replace', 'edit'],
		['Grep', 'search'],
		['search_files', 'search'],
		['Glob', 'search'],
		['WebSearch', 'web'],
		['Fetch', 'web'],
		['TodoWrite', 'todo'],
		['pLan_submit_draft', 'todo'],
		['Agent', 'subagent'],
		['TaskCreate', 'subagent'],
		['ListMcpResourcesTool', 'mcp'],
		['workpool', 'mcp'],
		['ask', 'default'],
	];

	it.each(cases)('工具 %s 归类为 %s', (name, expected) => {
		expect(resolveToolCategory(name)).toBe(expected);
	});

	it('未知工具回退 default', () => {
		expect(resolveToolCategory('future_tool')).toBe('default');
		expect(resolveToolCategory('')).toBe('default');
	});

	it('命名空间写法 web__fetch 归入 web', () => {
		expect(resolveToolCategory('web__fetch')).toBe('web');
	});

	it('MCP 命名空间前缀优先归入 mcp', () => {
		expect(resolveToolCategory('mcp__filesystem__read')).toBe('mcp');
	});
});

describe('resolveToolCardStatus 工具卡状态点', () => {
	it('无结果且未超时返回等待态', () => {
		expect(resolveToolCardStatus({ hasResult: false })).toBeNull();
	});

	it('成功结果返回 success', () => {
		expect(resolveToolCardStatus({ hasResult: true, success: true, exitCode: 0 })).toBe('success');
	});

	it('退出码非零返回 error', () => {
		expect(resolveToolCardStatus({ hasResult: true, success: true, exitCode: 1 })).toBe('error');
	});

	it('显式失败标记返回 error', () => {
		expect(resolveToolCardStatus({ hasResult: true, success: false })).toBe('error');
	});

	it('超时返回 timeout，且优先生效', () => {
		expect(resolveToolCardStatus({ hasResult: true, exitCode: 0, timedOut: true })).toBe('timeout');
		expect(resolveToolCardStatus({ hasResult: false, timedOut: true })).toBe('timeout');
	});

	it('状态修饰名与文案键正确', () => {
		expect(toolCardStatusModifier('success')).toBe('ok');
		expect(toolCardStatusModifier('error')).toBe('err');
		expect(toolCardStatusModifier('timeout')).toBe('timeout');
		expect(toolCardStatusLabelKey('success')).toBe('agent.toolCard.footer.success');
		expect(toolCardStatusLabelKey('error')).toBe('agent.toolCard.footer.failed');
		expect(toolCardStatusLabelKey('timeout')).toBe('agent.toolCard.footer.timedOut');
	});
});
