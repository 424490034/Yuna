/**
 * shell 进程参数协议单测：规格与命令行往返、畸形参数拒绝。
 */
import { parseShellProcessArgs, shellProcessArgs } from '../shellProcessProtocol';

describe('shell 进程参数协议', () => {
	it('只含命令时往返一致', () => {
		const spec = { command: 'printf hi' };
		const args = shellProcessArgs(spec);
		expect(args).toEqual(['--', 'printf hi']);
		expect(parseShellProcessArgs(args)).toEqual(spec);
	});

	it('source 与 cwd 按声明顺序编码', () => {
		const spec = { command: 'echo ok', source: '/tmp/env.sh', cwd: '/tmp' };
		const args = shellProcessArgs(spec);
		expect(args).toEqual(['--source', '/tmp/env.sh', '--cwd', '/tmp', '--', 'echo ok']);
		expect(parseShellProcessArgs(args)).toEqual(spec);
	});

	it('缺少命令分隔符或命令时判为畸形', () => {
		expect(parseShellProcessArgs([])).toBeUndefined();
		expect(parseShellProcessArgs(['--source', '/tmp/env.sh'])).toBeUndefined();
		expect(parseShellProcessArgs(['--', ''])).toEqual({ command: '' });
	});

	it('未知选项与多余命令参数判为畸形', () => {
		expect(parseShellProcessArgs(['--unknown', 'x', '--', 'echo'])).toBeUndefined();
		expect(parseShellProcessArgs(['--source', 'a', '--', 'echo', 'extra'])).toBeUndefined();
		expect(parseShellProcessArgs(['--source'])).toBeUndefined();
	});
});
