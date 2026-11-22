/**
 * shell 命令派发单测：patch 前置、工具命令宿主与宿主 shell 回落。
 */
import type { XdevState, XdevToolInstance } from '../../chat/ideXdevCore';

import { dispatchShellCommand } from '../shellCommandCore';

/** 当前平台是否 Windows */
const IS_WINDOWS = process.platform === 'win32';
/** 输出 hi 的平台命令 */
const PRINT_HI = IS_WINDOWS ? "Write-Output 'hi'" : "printf '%s\\n' hi";

/** 构造最小挂载工具 */
function makeTool(name: string): XdevToolInstance {
	return {
		name,
		description: '演示工具',
		jsonSchema: {
			type: 'object',
			properties: { file: { type: 'string' } },
			required: ['file'],
		},
		approvalTier: () => 'read',
		execute: async (args) => ({ text: `ok:${String((args as { file?: unknown }).file ?? '')}` }),
	};
}

/** 构造挂载状态 */
function makeState(tools: XdevToolInstance[]): XdevState {
	const map = new Map(tools.map((tool) => [tool.name, tool] as const));
	return {
		tools: map,
		mountedNames: new Set(map.keys()),
		builtInNames: new Set(map.keys()),
		isActive: () => false,
	};
}

describe('shell 命令派发', () => {
	it('apply_patch 命令把补丁正文交给补丁处理器', async () => {
		let received = '';
		const result = await dispatchShellCommand("apply_patch <<'EOF'\n*** Begin Patch\n*** End Patch\nEOF", {
			applyPatch: async (patch) => {
				received = patch;
				return {
					command: 'apply_patch',
					stdout: 'patched',
					stderr: '',
					exitCode: 0,
					signal: null,
					timedOut: false,
					canceled: false,
					failed: false,
					durationMs: 0,
				};
			},
		});
		expect(received).toBe('*** Begin Patch\n*** End Patch');
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toBe('patched');
	});

	it('apply_patch 缺少补丁正文时返回用法错误', async () => {
		const result = await dispatchShellCommand('apply_patch --help', {
			applyPatch: async () => {
				throw new Error('不应执行');
			},
		});
		expect(result.exitCode).toBe(2);
		expect(result.stderr).toContain('patch body');
	});

	it('挂载工具命令走命令宿主', async () => {
		const result = await dispatchShellCommand('demo --help', {
			toolCommand: { state: makeState([makeTool('demo')]), cwd: process.cwd() },
		});
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toContain('Usage:');
	});

	it('非工具命令回落到宿主 shell', async () => {
		const result = await dispatchShellCommand(PRINT_HI, {
			toolCommand: { state: makeState([makeTool('demo')]), cwd: process.cwd() },
			shell: { timeoutMs: 15_000 },
		});
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toContain('hi');
	});

	it('常用内建命令在系统 shell 之前接管', async () => {
		const result = await dispatchShellCommand('echo builtin-dispatch', {
			toolCommand: { state: makeState([makeTool('demo')]), cwd: process.cwd() },
			shell: { timeoutMs: 15_000 },
		});
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toBe('builtin-dispatch\n');
	});

	it('关闭内建派发时仍回落到宿主 shell', async () => {
		const result = await dispatchShellCommand(PRINT_HI, {
			builtin: { enabled: false },
			shell: { timeoutMs: 15_000 },
		});
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toContain('hi');
	});

	it('前置派发模式：内建接管返回结果，未接管返回 null 不启动 shell', async () => {
		const builtin = await dispatchShellCommand('echo pre-dispatch', { preDispatchOnly: true });
		expect(builtin?.stdout).toBe('pre-dispatch\n');
		expect(
			await dispatchShellCommand('yuna-pre-dispatch-unknown', { preDispatchOnly: true }),
		).toBeNull();
	});

	it('前置派发模式接管工具命令并保留派发记录', async () => {
		const result = await dispatchShellCommand('demo a.ts', {
			toolCommand: {
				state: makeState([makeTool('demo')]),
				cwd: process.cwd(),
				toolCallId: 'pre-dispatch-tool',
			},
			preDispatchOnly: true,
		});
		expect(result?.exitCode).toBe(0);
		expect(result?.stdout).toBe('ok:a.ts');
	});
});
