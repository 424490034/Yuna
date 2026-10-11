/**
 * shellIntegrationInjection 单测：参数表 1:1、判定函数、各 shell 分支与 zsh ZDOTDIR/filesToCopy 流程。
 * 平台以注入方式给定，故 POSIX 分支（bash/zsh/fish）在任意宿主平台均可验证。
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

/** zsh 场景隔离临时目录 */
let tmpRoot = '';

beforeAll(() => {
	tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'si-zsh-'));
});

afterAll(() => {
	fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** 期望的 zsh 专用 ZDOTDIR（用户名与应用名取自运行环境事实） */
function expectedZdotdir(root: string): string {
	return path.join(root, `${os.userInfo().username}-yuna-zsh`);
}

describe('判定函数', () => {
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
	it('默认参数表 + UTF-8 串并入 {1} 槽位，头部回补基线参数（决策 A）', () => {
		const r = getShellIntegrationInjection(
			makeParams({
				platform: 'win32',
				pwshUtf8Command: '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
			}),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		// info 基线参数在最前（与 powerShellInteractiveArgs 头部一致）
		expect(r.newArgs.slice(0, 4)).toEqual(['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass']);
		// info 参数表为上游模板；脚本根取真实解析结果，模板槽位格式与上游一致
		expect(r.newArgs[4]).toBe('-noexit');
		expect(r.newArgs[5]).toBe('-command');
		const cmd = r.newArgs[6] ?? '';
		expect(cmd).toMatch(/^try \{ \. ".+\\shellIntegration\.ps1" \} catch \{\}/);
		expect(cmd.endsWith('; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)')).toBe(true);
		expect(r.envMixin).toEqual({
			VSCODE_INJECTION: '1',
			TERM_PROGRAM: 'vscode',
			VSCODE_NONCE: 'n1',
			VSCODE_STABLE: '0',
		});
	});

	it('无 UTF-8 串时保持上游模板 1:1（不回补基线）', () => {
		const r = getShellIntegrationInjection(makeParams({ platform: 'win32' }), ENABLED);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs[0]).toBe('-noexit');
		expect(r.newArgs[1]).toBe('-command');
		expect(r.newArgs[2]).toMatch(/^try \{ \. ".+\\shellIntegration\.ps1" \} catch \{\}$/);
	});

	it('登录参数走 WindowsPwshLogin 模板', () => {
		const r = getShellIntegrationInjection(makeParams({ platform: 'win32', originalArgs: ['-l'] }), ENABLED);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs.slice(0, 2)).toEqual(['-l', '-noexit']);
	});

	it('脚本根目录存在但关键脚本缺失时回落 failure（打包资源残缺哨兵）', () => {
		// info 构造一个存在但不含 shellIntegration.ps1 的目录（mkdtemp 的空目录）
		const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'si-empty-'));
		try {
			const r = getShellIntegrationInjection(
				makeParams({ platform: 'win32', scriptRootOverride: emptyRoot }),
				ENABLED,
			);
			expect(r).toEqual({ type: 'failure', reason: 'FailedToFindShellIntegrationScript' });
		} finally {
			fs.rmSync(emptyRoot, { recursive: true, force: true });
		}
	});

	it('脚本根完全不存在时回落 failure（resolveShellIntegrationScriptRoot 兜底路径为垃圾值场景）', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'win32', scriptRootOverride: path.join(os.tmpdir(), 'si-no-such-root-404') }),
			ENABLED,
		);
		expect(r).toEqual({ type: 'failure', reason: 'FailedToFindShellIntegrationScript' });
	});

	it('生成的脚本路径指向仓库内真实脚本文件（非仅形状匹配）', () => {
		const r = getShellIntegrationInjection(makeParams({ platform: 'win32' }), ENABLED);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		const command = r.newArgs.find((arg) => arg.includes('shellIntegration.ps1')) ?? '';
		const scriptPath = /"(.+?shellIntegration\.ps1)"/.exec(command)?.[1] ?? '';
		expect(scriptPath).not.toBe('');
		expect(fs.existsSync(scriptPath)).toBe(true);
	});
});

describe('bash（POSIX 分支）', () => {
	it('无参数 → --init-file 指向脚本，环境含注入标记与稳定档位', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'linux', executable: '/bin/bash', originalArgs: undefined }),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs).toHaveLength(2);
		expect(r.newArgs[0]).toBe('--init-file');
		expect(r.newArgs[1]?.endsWith('shellIntegration-bash.sh')).toBe(true);
		expect(r.envMixin).toEqual({
			VSCODE_INJECTION: '1',
			TERM_PROGRAM: 'vscode',
			VSCODE_NONCE: 'n1',
			VSCODE_STABLE: '0',
		});
	});

	it('登录参数（含交互参数剥离）→ 追加 VSCODE_SHELL_LOGIN', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'darwin', executable: '/bin/bash', originalArgs: ['-i', '--login'] }),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.envMixin.VSCODE_SHELL_LOGIN).toBe('1');
		expect(r.newArgs[0]).toBe('--init-file');
	});

	it('非登录非空的既有参数 → UnsupportedArgs', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'linux', executable: '/bin/bash', originalArgs: ['-c', 'echo hi'] }),
			ENABLED,
		);
		expect(r).toEqual({ type: 'failure', reason: 'UnsupportedArgs' });
	});
});

describe('fish（POSIX 分支）', () => {
	it('无参数 → --init-command source 脚本，且不设稳定档位', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'darwin', executable: '/opt/homebrew/bin/fish', originalArgs: undefined }),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs).toHaveLength(2);
		expect(r.newArgs[0]).toBe('--init-command');
		expect(r.newArgs[1]).toMatch(/^source ".+shellIntegration\.fish"$/);
		expect(r.envMixin).toEqual({ VSCODE_INJECTION: '1', TERM_PROGRAM: 'vscode', VSCODE_NONCE: 'n1' });
	});

	it('登录参数 → 追加 -l 前缀', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'linux', executable: '/usr/bin/fish', originalArgs: ['-l'] }),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs[0]).toBe('-l');
		expect(r.newArgs[1]).toBe('--init-command');
	});
});

describe('注入环境共性', () => {
	it('补齐 TERM_PROGRAM=vscode：fish 激活脚本以此为门控，不匹配即 exit（会话秒退）', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'linux', executable: '/usr/bin/fish', originalArgs: undefined }),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.envMixin.TERM_PROGRAM).toBe('vscode');
	});
});

describe('zsh（ZDOTDIR 隔离流程）', () => {
	it('无参数 → -i，ZDOTDIR 指向专用目录，四支脚本按序复制到位', () => {
		const r = getShellIntegrationInjection(
			makeParams({
				platform: 'linux',
				executable: '/bin/zsh',
				originalArgs: undefined,
				tmpDir: tmpRoot,
				envZdotdir: '/home/u/.config/zsh',
			}),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		const zdotdir = expectedZdotdir(tmpRoot);
		expect(r.newArgs).toEqual(['-i']);
		expect(r.envMixin.ZDOTDIR).toBe(zdotdir);
		expect(r.envMixin.USER_ZDOTDIR).toBe('/home/u/.config/zsh');
		// info sticky bit 流程在 ENOENT 时自建目录，故此处目录应已存在
		expect(fs.existsSync(zdotdir)).toBe(true);
		expect(r.filesToCopy?.map((f) => path.basename(f.dest))).toEqual(['.zshrc', '.zprofile', '.zshenv', '.zlogin']);
		expect(r.filesToCopy?.map((f) => path.basename(f.source))).toEqual([
			'shellIntegration-rc.zsh',
			'shellIntegration-profile.zsh',
			'shellIntegration-env.zsh',
			'shellIntegration-login.zsh',
		]);
		expect(r.filesToCopy?.every((f) => f.dest.startsWith(zdotdir))).toBe(true);
	});

	it('登录参数 → -il', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'darwin', executable: '/bin/zsh', originalArgs: ['--login'], tmpDir: tmpRoot }),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs).toEqual(['-il']);
		// info zsh 登录分支不设 VSCODE_SHELL_LOGIN（与上游一致：zsh 由 -il 自身加载 profile）
		expect(r.envMixin.VSCODE_SHELL_LOGIN).toBeUndefined();
	});

	it('未提供会话 ZDOTDIR 时回落用户主目录', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'linux', executable: '/bin/zsh', originalArgs: [], tmpDir: tmpRoot }),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.envMixin.USER_ZDOTDIR).toBe(os.homedir());
	});

	it('skipStickyBit 跳过权限设置与目录创建', () => {
		const skipRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'si-skip-'));
		try {
			const r = getShellIntegrationInjection(
				makeParams({
					platform: 'linux',
					executable: '/bin/zsh',
					originalArgs: [],
					tmpDir: skipRoot,
					skipStickyBit: true,
				}),
				ENABLED,
			);
			if (r.type !== 'injection') {
				throw new Error('expect injection');
			}
			expect(fs.existsSync(expectedZdotdir(skipRoot))).toBe(false);
			expect(r.envMixin.ZDOTDIR).toBe(expectedZdotdir(skipRoot));
			expect(r.filesToCopy).toHaveLength(4);
		} finally {
			fs.rmSync(skipRoot, { recursive: true, force: true });
		}
	});

	it('ZDOTDIR 路径被普通文件占位 → 归入目录类失败，不产出错误注入', () => {
		const blocker = path.join(tmpRoot, 'blocker-file');
		fs.writeFileSync(blocker, 'x');
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'linux', executable: '/bin/zsh', originalArgs: [], tmpDir: blocker }),
			ENABLED,
		);
		if (r.type !== 'failure') {
			throw new Error('expect failure');
		}
		// info 父路径为普通文件时的真实失败点随宿主文件系统语义而变：POSIX 的 chmod 报 ENOTDIR
		// info （非 ENOENT，归 sticky bit 失败）；Windows 的 chmod 报 ENOENT 但随后的 mkdir 失败
		// info （归临时目录失败）。按宿主平台精确断言，避免两个失败原因被对调后仍通过
		expect(r.reason).toBe(process.platform === 'win32' ? 'FailedToCreateTmpDir' : 'FailedToSetStickyBit');
	});
});

describe('pwsh（POSIX 平台）', () => {
	it('无参数 → -noexit -command 加载 ps1', () => {
		const r = getShellIntegrationInjection(
			makeParams({ platform: 'linux', executable: '/usr/bin/pwsh', originalArgs: undefined }),
			ENABLED,
		);
		if (r.type !== 'injection') {
			throw new Error('expect injection');
		}
		expect(r.newArgs.slice(0, 2)).toEqual(['-noexit', '-command']);
		expect(r.newArgs[2]).toMatch(/^\. ".+shellIntegration\.ps1"$/);
		expect(r.envMixin.VSCODE_STABLE).toBe('0');
	});
});

describe('非登录且带不可识别参数', () => {
	it.each([
		['bash', 'linux', '/bin/bash'],
		['fish', 'linux', '/usr/bin/fish'],
		['zsh', 'linux', '/bin/zsh'],
		['pwsh（POSIX）', 'linux', '/usr/bin/pwsh'],
		['pwsh（Windows）', 'win32', 'C:/Program Files/PowerShell/7/pwsh.exe'],
	])('%s 传入 -c 参数 → UnsupportedArgs', (_name, platform, executable) => {
		expect(
			getShellIntegrationInjection(
				makeParams({ platform: platform as NodeJS.Platform, executable, originalArgs: ['-c', 'echo hi'] }),
				ENABLED,
			),
		).toEqual({ type: 'failure', reason: 'UnsupportedArgs' });
	});
});

describe('不支持的 shell', () => {
	it('cmd.exe / Windows bash.exe / 未知 POSIX shell → UnsupportedShell', () => {
		expect(
			getShellIntegrationInjection(
				makeParams({ platform: 'win32', executable: 'C:/Windows/System32/cmd.exe' }),
				ENABLED,
			),
		).toEqual({ type: 'failure', reason: 'UnsupportedShell' });
		expect(
			getShellIntegrationInjection(
				makeParams({ platform: 'win32', executable: 'C:/Program Files/Git/bin/bash.exe' }),
				ENABLED,
			),
		).toEqual({ type: 'failure', reason: 'UnsupportedShell' });
		expect(
			getShellIntegrationInjection(makeParams({ platform: 'linux', executable: '/bin/dash' }), ENABLED),
		).toEqual({ type: 'failure', reason: 'UnsupportedShell' });
	});
});

describe('开关与基础 gate', () => {
	it('开关关闭 → InjectionSettingDisabled；无可执行 → NoExecutable', () => {
		expect(getShellIntegrationInjection(makeParams(), { enabled: false })).toEqual({
			type: 'failure',
			reason: 'InjectionSettingDisabled',
		});
		expect(getShellIntegrationInjection(makeParams({ executable: '' }), ENABLED)).toEqual({
			type: 'failure',
			reason: 'NoExecutable',
		});
	});
});
