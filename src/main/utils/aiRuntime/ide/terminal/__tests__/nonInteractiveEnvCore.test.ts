/**
 * nonInteractiveEnvCore 测试 — 非交互命令环境统一注入。
 *
 * 覆盖：分页器/编辑器/凭据提示的统一关闭、Windows 专属项（GCM/Python UTF-8）、
 * POSIX 区域设置固定、显式覆盖优先、Windows 键名大小写不敏感合并、CI 退出开关。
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
		expect(NON_INTERACTIVE_ENV.npm_config_yes).toBe('true');
		expect(NON_INTERACTIVE_ENV.PIP_NO_INPUT).toBe('1');
		expect(NON_INTERACTIVE_ENV.DEBIAN_FRONTEND).toBe('noninteractive');
	});
});

describe('buildNonInteractiveEnv 平台差异', () => {
	it('Windows 注入 GCM 非交互与 Python UTF-8，不固定 POSIX locale', () => {
		const env = buildNonInteractiveEnv({ baseEnv: {}, platform: 'win32' });
		expect(env.GCM_INTERACTIVE).toBe('never');
		expect(env.PYTHONIOENCODING).toBe('utf-8');
		expect(env.PYTHONUTF8).toBe('1');
		expect(env.LANG).toBeUndefined();
		expect(env.LC_ALL).toBeUndefined();
	});

	it('POSIX 固定 C.UTF-8 区域设置且不注入 GCM', () => {
		const env = buildNonInteractiveEnv({ baseEnv: {}, platform: 'darwin' });
		expect(env.LANG).toBe('C.UTF-8');
		expect(env.LC_ALL).toBe('C.UTF-8');
		expect(env.GCM_INTERACTIVE).toBeUndefined();
	});

	it('inheritLocale 时保留继承的区域设置', () => {
		const env = buildNonInteractiveEnv({
			baseEnv: { LANG: 'zh_CN.UTF-8' },
			platform: 'linux',
			inheritLocale: true,
		});
		expect(env.LANG).toBe('zh_CN.UTF-8');
		expect(env.LC_ALL).toBeUndefined();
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
