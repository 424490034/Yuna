/**
 * 命令运行轨迹单测：正常退出、信号/超时、目录切换、无变化、失败命令与 details 序列化。
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { runCommandBuiltin } from '../runCommandBuiltinCore';
import { dispatchShellCommand } from '../shellCommandCore';
import {
	buildShellRunTrace,
	detectErrexitEnabled,
	parseCwdCommandOperand,
	resolveMovedCwd,
	serializeShellRunTraceForDetails,
} from '../shellRunTraceCore';

/** 每个用例独立临时目录 */
let workDir: string;

beforeEach(() => {
	workDir = mkdtempSync(path.join(tmpdir(), 'yuna-shell-trace-'));
});

afterEach(() => {
	rmSync(workDir, { recursive: true, force: true });
});

describe('进程结束观测', () => {
	it('正常退出记录退出码与 exit 方式', () => {
		const trace = buildShellRunTrace({
			command: 'echo hi',
			cwd: workDir,
			exitCode: 0,
			signal: null,
		});
		expect(trace.exited).toEqual({ by: 'exit', code: 0, signal: null });
		expect(trace.errexit).toBeUndefined();
		expect(trace.movedCwd).toBeUndefined();
	});

	it('信号终止记录 signal 方式与信号名', () => {
		const trace = buildShellRunTrace({
			command: 'sleep 10',
			cwd: workDir,
			exitCode: null,
			signal: 'SIGTERM',
		});
		expect(trace.exited).toEqual({ by: 'signal', code: null, signal: 'SIGTERM' });
	});

	it('超时强制终止按 signal 方式记录', () => {
		const trace = buildShellRunTrace({
			command: 'sleep 10',
			cwd: workDir,
			exitCode: -1,
			signal: null,
			timedOut: true,
		});
		expect(trace.exited.by).toBe('signal');
		expect(trace.exited.code).toBe(-1);
	});
});

describe('目录切换观测', () => {
	it('成功的纯 cd 记录 from/to', () => {
		const target = path.join(workDir, 'sub');
		mkdirSync(target);
		const trace = buildShellRunTrace({
			command: 'cd sub',
			cwd: workDir,
			exitCode: 0,
			signal: null,
		});
		expect(trace.movedCwd).toEqual({ from: path.resolve(workDir), to: path.resolve(target) });
	});

	it('成功的 pushd 记录 from/to', () => {
		const target = path.join(workDir, 'sub');
		mkdirSync(target);
		expect(resolveMovedCwd('pushd sub', workDir, 0)).toEqual({
			from: path.resolve(workDir),
			to: path.resolve(target),
		});
	});

	it('非目录切换命令与目录未变化时不记录', () => {
		expect(resolveMovedCwd('ls', workDir, 0)).toBeUndefined();
		expect(resolveMovedCwd('echo cd sub', workDir, 0)).toBeUndefined();
		expect(resolveMovedCwd('cd .', workDir, 0)).toBeUndefined();
		expect(resolveMovedCwd('cd sub && ls', workDir, 0)).toBeUndefined();
	});

	it('目录切换失败时不记录', () => {
		expect(resolveMovedCwd('cd missing-dir', workDir, 1)).toBeUndefined();
		expect(resolveMovedCwd('cd missing-dir', workDir, 0)).toBeUndefined();
	});

	it('解析拒绝无法可靠还原目标的形态', () => {
		expect(parseCwdCommandOperand('cd sub')).toBe('sub');
		expect(parseCwdCommandOperand('cd "two words"')).toBe('two words');
		expect(parseCwdCommandOperand('cd ~/repo')).toBeNull();
		expect(parseCwdCommandOperand('cd $HOME')).toBeNull();
		expect(parseCwdCommandOperand('cd -')).toBeNull();
	});
});

describe('errexit 命中观测', () => {
	it('显式 set -e 后失败记录 errexit', () => {
		const trace = buildShellRunTrace({
			command: 'set -e; false',
			cwd: workDir,
			exitCode: 1,
			signal: null,
		});
		expect(trace.exited).toEqual({ by: 'exit', code: 1, signal: null });
		expect(trace.errexit).toBe(true);
	});

	it('普通失败命令不记录 errexit', () => {
		const trace = buildShellRunTrace({
			command: 'false',
			cwd: workDir,
			exitCode: 1,
			signal: null,
		});
		expect(trace.errexit).toBeUndefined();
	});

	it('set +e 关闭后失败不记录 errexit', () => {
		expect(detectErrexitEnabled('set +e; false')).toBe(false);
		const trace = buildShellRunTrace({
			command: 'set +e; false',
			cwd: workDir,
			exitCode: 1,
			signal: null,
		});
		expect(trace.errexit).toBeUndefined();
	});

	it('set -o errexit 与组合短选项均识别', () => {
		expect(detectErrexitEnabled('set -o errexit')).toBe(true);
		expect(detectErrexitEnabled('set -eu; false')).toBe(true);
		expect(detectErrexitEnabled('false; set -e')).toBe(true);
		expect(detectErrexitEnabled('false; set +e')).toBe(false);
	});
});

describe('trace 接入执行结果与 details', () => {
	it('内建命令结果携带 trace', async () => {
		const result = await runCommandBuiltin({ command: 'false', cwd: workDir });
		expect(result?.trace?.exited).toEqual({ by: 'exit', code: 1, signal: null });
	});

	it('命令派发结果保留 trace', async () => {
		const result = await dispatchShellCommand('echo trace-dispatch', { preDispatchOnly: true });
		expect(result?.trace?.exited.by).toBe('exit');
		expect(result?.trace?.exited.code).toBe(0);
	});

	it('详情序列化保留结构化字段并可 JSON 往返', () => {
		const trace = buildShellRunTrace({
			command: 'set -e; cd sub; false',
			cwd: workDir,
			exitCode: 1,
			signal: null,
		});
		const details = serializeShellRunTraceForDetails(trace);
		expect(details.trace).toEqual(trace);
		const parsed = JSON.parse(JSON.stringify(details)) as {
			trace: { exited: { by: string }; errexit?: boolean };
		};
		expect(parsed.trace.exited.by).toBe('exit');
		expect(parsed.trace.errexit).toBe(true);
		expect(serializeShellRunTraceForDetails(undefined)).toEqual({});
	});
});
