/**
 * nonInteractiveEnvCore 测试 — 非交互命令环境统一注入。
 *
 * 覆盖：分页器/编辑器/凭据提示的统一关闭、GCM 凭据弹窗关闭、Python UTF-8、
 * 各平台区域设置固定（含 macOS 可加载 locale）、显式覆盖优先、
 * Windows 键名大小写不敏感合并、CI 退出开关。
 */

import { buildNonInteractiveEnv, NON_INTERACTIVE_ENV } from '../nonInteractiveEnvCore';

describe('buildNonInteractiveEnv 分页器与编辑器', () => {
	it('默认关闭全部分页器与交互式编辑器', () => {
		const env = buildNonInteractiveEnv({ baseEnv: {}, platform: 'linux' });
		expect(env.PAGER).toBe('cat');
		expect(env.GIT_PAGER).toBe('cat');
		expect(env.LESS).toBe('FRX');
		expect(env.GIT_EDITOR).toBe('true');
		expect(env.GIT_SEQUENCE_EDITOR).toBe('true');
		expect(env.VISUAL).toBe('true');
		expect(env.EDITOR).toBe('true');
		expect(env.GIT_TERMINAL_PROMPT).toBe('0');
	});

	it('默认值表包含凭据与包管理器非交互开关', () => {
		expect(NON_INTERACTIVE_ENV.SSH_ASKPASS).toBe('false');
		expect(NON_INTERACTIVE_ENV.GCM_INTERACTIVE).toBe('never');
		expect(NON_INTERACTIVE_ENV.npm_config_yes).toBe('true');
		expect(NON_INTERACTIVE_ENV.PIP_NO_INPUT).toBe('1');
		expect(NON_INTERACTIVE_ENV.DEBIAN_FRONTEND).toBe('noninteractive');
	});
});

describe('buildNonInteractiveEnv 平台差异', () => {
	it('Windows 注入 GCM 非交互、Python UTF-8 与固定 locale', () => {
		const env = buildNonInteractiveEnv({ baseEnv: {}, platform: 'win32' });
		expect(env.GCM_INTERACTIVE).toBe('never');
		expect(env.PYTHONIOENCODING).toBe('utf-8');
		expect(env.PYTHONUTF8).toBe('1');
		expect(env.LANG).toBe('C.UTF-8');
		expect(env.LC_ALL).toBe('C.UTF-8');
	});

	it('全平台固定区域设置覆盖继承值（Linux/Windows）', () => {
		for (const platform of ['linux', 'win32'] as const) {
			const env = buildNonInteractiveEnv({
				baseEnv: { LANG: 'de_DE.UTF-8', LC_ALL: 'de_DE.UTF-8', LC_COLLATE: 'de_DE.UTF-8' },
				platform,
			});
			expect(env.LANG).toBe('C.UTF-8');
			expect(env.LC_ALL).toBe('C.UTF-8');
			expect(env.LC_COLLATE).toBe('de_DE.UTF-8');
		}
	});

	it('macOS 固定可加载区域设置：各分类 C + LC_CTYPE UTF-8 + LC_ALL 置空', () => {
		const baseEnv = {
			LANG: 'de_DE.UTF-8',
			LC_ALL: 'de_DE.UTF-8',
			LC_COLLATE: 'de_DE.UTF-8',
			LC_NUMERIC: 'de_DE',
		};
		const env = { ...baseEnv, ...buildNonInteractiveEnv({ baseEnv, platform: 'darwin' }) };
		// POSIX 查找顺序：LC_ALL（非空）→ 分类 → LANG
		const effective = (category: string): string | undefined =>
			[env.LC_ALL, env[category as keyof typeof env], env.LANG].find((value) => value);
		for (const category of ['LC_COLLATE', 'LC_MESSAGES', 'LC_MONETARY', 'LC_NUMERIC', 'LC_TIME']) {
			expect(effective(category)).toBe('C');
		}
		expect(effective('LC_CTYPE')).toBe('en_US.UTF-8');
		expect(env.LC_ALL).toBe('');
	});

	it('inheritLocale 时保留继承的区域设置，Windows 缺省仍补 UTF-8', () => {
		const posix = buildNonInteractiveEnv({
			baseEnv: { LANG: 'zh_CN.UTF-8' },
			platform: 'linux',
			inheritLocale: true,
		});
		expect(posix.LANG).toBe('zh_CN.UTF-8');
		expect(posix.LC_ALL).toBeUndefined();

		const windowsUnset = buildNonInteractiveEnv({
			baseEnv: {},
			platform: 'win32',
			inheritLocale: true,
		});
		expect(windowsUnset.LC_ALL).toBe('C.UTF-8');

		const windowsInherited = buildNonInteractiveEnv({
			baseEnv: { LC_CTYPE: 'en_US.UTF-8' },
			platform: 'win32',
			inheritLocale: true,
		});
		expect(windowsInherited.LANG).toBeUndefined();
		expect(windowsInherited.LC_ALL).toBeUndefined();
	});

	it('显式区域设置覆盖跳过固定，其他分类保持继承', () => {
		const env = buildNonInteractiveEnv({
			baseEnv: {},
			platform: 'win32',
			overrides: { LC_CTYPE: 'en_US.UTF-8', PYTHONUTF8: '0' },
		});
		expect(env.LANG).toBeUndefined();
		expect(env.LC_ALL).toBeUndefined();
		expect(env.LC_CTYPE).toBe('en_US.UTF-8');
		expect(env.PYTHONUTF8).toBe('0');
		expect(env.PYTHONIOENCODING).toBeUndefined();
	});
});

describe('buildNonInteractiveEnv 覆盖与合并', () => {
	it('显式覆盖优先于默认值', () => {
		const env = buildNonInteractiveEnv({
			baseEnv: {},
			platform: 'linux',
			overrides: { PAGER: 'less', EDITOR: 'vim', LANG: 'en_US.UTF-8' },
		});
		expect(env.PAGER).toBe('less');
		expect(env.EDITOR).toBe('vim');
		expect(env.LANG).toBe('en_US.UTF-8');
	});

	it('Windows 键名大小写不敏感合并，不产生重复键', () => {
		const env = buildNonInteractiveEnv({
			baseEnv: { Path: 'C:\\base', pager: 'more' },
			platform: 'win32',
			overrides: { PATH: 'C:\\override' },
		});
		const lowered = Object.keys(env).map((key) => key.toLowerCase());
		expect(new Set(lowered).size).toBe(lowered.length);
		expect(env.pager).toBe('cat');
		expect(env.Path).toBe('C:\\override');
		expect(env.PATH).toBeUndefined();
	});

	it('baseEnv 中未定义的变量被丢弃', () => {
		const env = buildNonInteractiveEnv({
			baseEnv: { DROPPED: undefined, KEPT: 'yes' },
			platform: 'linux',
		});
		expect(env.KEPT).toBe('yes');
		expect('DROPPED' in env).toBe(false);
	});

	it('YUNA_BASH_NO_CI 退出自动 CI 注入', () => {
		const env = buildNonInteractiveEnv({
			baseEnv: { YUNA_BASH_NO_CI: '1' },
			platform: 'linux',
		});
		expect(env.CI).toBeUndefined();
		expect(env.AGENT).toBe('1');
	});
});
