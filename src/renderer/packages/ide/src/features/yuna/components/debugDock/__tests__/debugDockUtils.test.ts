// info debugDock 纯工具单测：断点分组、栈帧定位、launch/attach 参数、变量树合并

import type { DapStackFrame } from '../../../../../../../agent-chat/src/apis/dap';
import {
	buildAttachParams,
	buildLaunchParams,
	formatFrameLocation,
	groupBreakpointsByFile,
	parseLaunchArgs,
	variableNodeKey,
} from '../debugDockUtils';

describe('debugDockUtils', () => {
	it('按文件分组断点并保持出现顺序', () => {
		const groups = groupBreakpointsByFile([
			{ file: '/a.py', line: 1 },
			{ file: '/b.py', line: 2 },
			{ file: '/a.py', line: 3 },
		]);
		expect(groups.map((group) => group.file)).toEqual(['/a.py', '/b.py']);
		expect(groups[0].items.map((item) => item.line)).toEqual([1, 3]);
	});

	it('格式化栈帧定位文本（缺省字段省略）', () => {
		const frame: DapStackFrame = { id: 1, name: 'main', source: { path: '/w/main.py' }, line: 3, column: 5 };
		expect(formatFrameLocation(frame)).toBe('/w/main.py:3:5');
		expect(formatFrameLocation({ id: 2, name: 'x' })).toBe('');
	});

	it('解析启动参数并按空白切分', () => {
		expect(parseLaunchArgs(' --flag   value ')).toEqual(['--flag', 'value']);
		expect(parseLaunchArgs('')).toEqual([]);
		expect(parseLaunchArgs(undefined)).toEqual([]);
	});

	it('组装 launch 参数仅保留非空字段', () => {
		expect(buildLaunchParams({ adapter: 'debugpy', program: '/w/main.py', args: '--x 1', cwd: '/w' })).toEqual({
			adapter: 'debugpy',
			program: '/w/main.py',
			cwd: '/w',
			args: ['--x', '1'],
		});
		expect(buildLaunchParams({ adapter: 'debugpy' })).toEqual({ adapter: 'debugpy' });
	});

	it('组装 attach 参数仅保留非空字段', () => {
		expect(buildAttachParams({ adapter: 'debugpy', pid: 42, port: 5678, host: '127.0.0.1' })).toEqual({
			adapter: 'debugpy',
			pid: 42,
			port: 5678,
			host: '127.0.0.1',
		});
		expect(buildAttachParams({ adapter: 'debugpy' })).toEqual({ adapter: 'debugpy' });
	});

	it('生成稳定变量节点 key', () => {
		expect(variableNodeKey('scope', 'x', 7)).toBe('scope/x#7');
	});
});
