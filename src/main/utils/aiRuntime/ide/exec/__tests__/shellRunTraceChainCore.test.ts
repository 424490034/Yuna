/**
 * 命令链运行轨迹单测：cd 链、分号链、pushd/popd、set -e 链内位置与不安全形态。
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import {
	buildShellRunTrace,
	detectErrexitEnabled,
	resolveMovedCwd,
} from '../shellRunTraceCore';

/** 每个用例独立临时目录 */
let workDir: string;

beforeEach(() => {
	workDir = mkdtempSync(path.join(tmpdir(), 'yuna-shell-chain-'));
});

afterEach(() => {
	rmSync(workDir, { recursive: true, force: true });
});

/**
 * 在临时目录内创建子目录。
 * @param segments 相对路径片段
 * @returns 子目录绝对路径
 */
function makeDir(...segments: string[]): string {
	const target = path.join(workDir, ...segments);
	mkdirSync(target, { recursive: true });
	return target;
}

describe('命令链目录切换', () => {
	it('cd && 链成功时记录最终目录', () => {
		const target = makeDir('sub');
		const trace = buildShellRunTrace({
			command: 'cd sub && echo ok',
			cwd: workDir,
			exitCode: 0,
			signal: null,
		});
		expect(trace.movedCwd).toEqual({ from: path.resolve(workDir), to: path.resolve(target) });
	});

	it('cd 后分号链命令失败仍记录已生效的目录切换', () => {
		const target = makeDir('sub');
		const trace = buildShellRunTrace({
			command: 'cd sub; false',
			cwd: workDir,
			exitCode: 1,
			signal: null,
		});
		expect(trace.movedCwd).toEqual({ from: path.resolve(workDir), to: path.resolve(target) });
	});

	it('cd 目标不存在时后续命令仍执行但不记录目录', () => {
		expect(resolveMovedCwd('cd missing; echo ok', workDir, 0)).toBeUndefined();
	});

	it('pushd/popd 按目录栈推导最终目录', () => {
		const a = makeDir('a');
		makeDir('a', 'b');
		const trace = buildShellRunTrace({
			command: 'pushd a && pushd b && popd',
			cwd: workDir,
			exitCode: 0,
			signal: null,
		});
		expect(trace.movedCwd).toEqual({ from: path.resolve(workDir), to: path.resolve(a) });
	});

	it('pushd 后 popd 回到起点时不记录净变化', () => {
		makeDir('a');
		expect(resolveMovedCwd('pushd a; popd', workDir, 0)).toBeUndefined();
	});

	it('链内多次 cd 最终回到起点时不记录净变化', () => {
		makeDir('sub');
		expect(resolveMovedCwd('cd sub; cd ..', workDir, 0)).toBeUndefined();
	});
});

describe('命令链 errexit 位置', () => {
	it('set -e 位于链中并生效时记录 errexit', () => {
		const trace = buildShellRunTrace({
			command: 'echo hi; set -e; false',
			cwd: workDir,
			exitCode: 1,
			signal: null,
		});
		expect(trace.errexit).toBe(true);
	});

	it('set +e 在链中关闭后失败不记录 errexit', () => {
		expect(detectErrexitEnabled('set -e; set +e')).toBe(false);
		const trace = buildShellRunTrace({
			command: 'set -e; set +e; false',
			cwd: workDir,
			exitCode: 1,
			signal: null,
		});
		expect(trace.errexit).toBeUndefined();
	});

	it('分号链末尾的 set -e 计入终态', () => {
		expect(detectErrexitEnabled('echo hi; set -e')).toBe(true);
	});
});

describe('命令链不安全形态', () => {
	it('变量、通配与命令替换不记录目录', () => {
		makeDir('sub');
		expect(resolveMovedCwd('cd "$DIR"', workDir, 0)).toBeUndefined();
		expect(resolveMovedCwd('cd s*', workDir, 0)).toBeUndefined();
		expect(resolveMovedCwd('cd $(echo sub)', workDir, 0)).toBeUndefined();
		expect(resolveMovedCwd('cd `echo sub`', workDir, 0)).toBeUndefined();
	});

	it('含空格的引号路径按字面量记录', () => {
		const target = makeDir('two words');
		const trace = buildShellRunTrace({
			command: 'cd "two words" && echo ok',
			cwd: workDir,
			exitCode: 0,
			signal: null,
		});
		expect(trace.movedCwd).toEqual({ from: path.resolve(workDir), to: path.resolve(target) });
	});

	it('目录未变化或非目录命令不记录', () => {
		expect(resolveMovedCwd('cd .', workDir, 0)).toBeUndefined();
		expect(resolveMovedCwd('pwd', workDir, 0)).toBeUndefined();
	});
});
