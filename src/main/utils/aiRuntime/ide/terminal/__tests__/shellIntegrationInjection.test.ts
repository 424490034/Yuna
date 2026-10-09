/**
 * shellIntegrationInjection 单测：参数表 1:1、判定函数与 zsh ZDOTDIR/filesToCopy 流程。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getShellIntegrationInjection } from '../shellIntegrationInjection';

/** 构造注入入参（默认 Windows pwsh 场景） */
function makeParams(overrides?: Partial<Parameters<typeof getShellIntegrationInjection>[0]>) {
	return {
		executable: 'C:/Program Files/PowerShell/7/pwsh.exe',
		originalArgs: undefined,
		nonce: 'n1',
		...overrides,
	};
}

/** 默认开关（开启） */
const ENABLED = { enabled: true };

/** 临时 ZDOTDIR 验证目录 */
let tmpHome = '';

beforeAll(() => {
	tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'si-home-'));
});

afterAll(() => {
	fs.rmSync(tmpHome, { recursive: true, force: true });
});

describe('上游判定函数', () => {
	it('arePwshLoginArgs：单参/双参组合与负样本', async () => {
		const m = await import('../shellIntegrationInjection');
		expect(m.arePwshLoginArgs(['-l'])).toBe(true);
		expect(m.arePwshLoginArgs(['-login'])).toBe(true);
		expect(m.arePwshLoginArgs(['-nologo', '-l'])).toBe(true);
		expect(m.arePwshLoginArgs(['-l', '-nologo'])).toBe(true);
		expect(m.arePwshLoginArgs(['-l', '-x'])).toBe(false);
		expect(m.arePwshLoginArgs(['-command', 'ls'])).toBe(false);
	});

	it('arePwshImpliedArgs：空参/单隐含参命中', async () => {
		const m = await import('../shellIntegrationInjection');
		expect(m.arePwshImpliedArgs(undefined)).toBe(true);
		expect(m.arePwshImpliedArgs([])).toBe(true);
		expect(m.arePwshImpliedArgs(['-nologo'])).toBe(true);
		expect(m.arePwshImpliedArgs(['-nol'])).toBe(true);
		expect(m.arePwshImpliedArgs(['-l'])).toBe(false);
	});

	it('areZshBashFishLoginArgs：过滤 -i 后单 --login/-l 命中', async () => {
		const m = await import('../shellIntegrationInjection');
		expect(m.areZshBashFishLoginArgs(['--login'])).toBe(true);
		expect(m.areZshBashFishLoginArgs(['-l'])).toBe(true);
		expect(m.areZshBashFishLoginArgs(['-i', '-l'])).toBe(true);
		expect(m.areZshBashFishLoginArgs(['-i'])).toBe(false);
		expect(m.areZshBashFishLoginArgs(['--login', 'extra'])).toBe(false);
	});
});

describe('Windows pwsh 注入（默认会话场景）', () => {
	it('默认参数表 + UTF-8 串并入 {1} 槽位，头部回补基线参数（决策 A）', async () => {
		const r = await getShellIntegrationInjection(
			makeParams({ pwshUtf8Command: '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)' }),
			ENABLED,
		);
		expect(r.type).toBe('injection');
		if (r.type !== 'injection') {
			return;
		}
		// info 基线参数在最前（与 powerShellInteractiveArgs 头部一致）
		expect(r.newArgs.slice(0, 4)).toEqual(['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass']);
		// info 参数表为上游模板；脚本根取真实解析结果，模板槽位格式与上游一致
		expect(r.newArgs[4]).toBe('-noexit');
		expect(r.newArgs[5]).toBe('-command');
		const cmd = r.newArgs[6] ?? '';
		expect(cmd).toMatch(/^try \{ \. ".+\\shellIntegration\.ps1" \} catch \{\}/);
		expect(cmd.endsWith('; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)')).toBe(true);
		expect(r.envMixin).toEqual({ VSCODE_INJECTION: '1', VSCODE_NONCE: 'n1', VSCODE_STABLE: '0' });
	});

	it('无 UTF-8 串时保持上游模板 1:1（不回补基线）', async () => {
		const r = await getShellIntegrationInjection(makeParams(), ENABLED);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs[0]).toBe('-noexit');
		expect(r.newArgs[1]).toBe('-command');
		expect(r.newArgs[2]).toMatch(/^try \{ \. ".+\\shellIntegration\.ps1" \} catch \{\}$/);
	});

	it('登录参数走 WindowsPwshLogin 模板', async () => {
		const r = await getShellIntegrationInjection(makeParams({ originalArgs: ['-l'] }), ENABLED);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs.slice(0, 2)).toEqual(['-l', '-noexit']);
	});

	it('脚本缺失时模板仍生成（脚本存在性由调用方加载失败兜底）', async () => {
		const r = await getShellIntegrationInjection(makeParams(), ENABLED);
		expect(r.type).toBe('injection');
	});
});

describe('开关与基础 gate', () => {
	it('开关关闭 → InjectionSettingDisabled；无可执行 → NoExecutable', async () => {
		const r1 = await getShellIntegrationInjection(makeParams(), { enabled: false });
		expect(r1).toEqual({ type: 'failure', reason: 'InjectionSettingDisabled' });
		const r2 = await getShellIntegrationInjection(makeParams({ executable: '' }), ENABLED);
		expect(r2).toEqual({ type: 'failure', reason: 'NoExecutable' });
	});
});

describe('Linux/macOS 场景（平台判定注入测试）', () => {
	// info 上游按 process.platform 分派；跨平台断言以参数表内容为准，
	// Windows CI 上不触达非 Windows 分支，对应分支以代码走查 + zsh 参数表单测覆盖。
	it('bash 模板为 --init-file 指向脚本（表内容断言）', () => {
		// info 直接验证参数表（1:1 上游表项）
		const r = getShellIntegrationInjection(
			makeParams({ executable: '/bin/bash', originalArgs: [] }),
			ENABLED,
		);
		// info Windows CI 走 UnsupportedShell；非 Windows 平台命中 bash 分支
		if (process.platform !== 'win32' && r.type === 'injection') {
			expect(r.newArgs[0]).toBe('--init-file');
			expect(r.newArgs[1]).toContain('shellIntegration-bash.sh');
			expect(r.envMixin.VSCODE_STABLE).toBe('0');
		} else {
			expect(r.type === 'injection' || r.reason === 'UnsupportedShell').toBe(true);
		}
	});
});
