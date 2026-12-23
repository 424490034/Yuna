/**
 * 终端工具卡片摘要测试：命令正文可能位于 command（run/exec）或 data（write），必须显示在单行摘要中。
 */
import { summarizeTerminalArgs } from '../../../../../../agent-chat/src/utils/terminalToolSummary';

describe('summarizeTerminalArgs', () => {
	it('write 动作从 data 提取命令正文并带会话前缀', () => {
		const summary = summarizeTerminalArgs({
			action: 'write',
			session_id: 'abcdef123456',
			data: 'echo hello\r',
		});
		expect(summary).toBe('write #abcdef12 echo hello');
	});

	it('run 动作从 command 提取命令正文', () => {
		const summary = summarizeTerminalArgs({
			action: 'run',
			command: 'pnpm test',
		});
		expect(summary).toBe('run pnpm test');
	});

	it('open 动作在没有命令时回退标题', () => {
		const summary = summarizeTerminalArgs({ action: 'open', title: 'dev server' });
		expect(summary).toBe('open dev server');
	});

	it('空命令只显示动作，不产出多余分隔符', () => {
		expect(summarizeTerminalArgs({ action: 'read', session_id: 'x' })).toBe('read #x');
	});
});
