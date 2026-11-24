/**
 * @jest-environment node
 */
// info 本模块经 lspJsonRpcClient 间接加载协议运行时，jsdom 会命中 browser/ESM 条件解析失败
import path from 'node:path';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { expandEnvPlaceholders, resolveLspServerSpec, resolveSessionSpec } from './lspSessionStarter';

/** 构造最小可用配置 */
function mkConfig(overrides: Partial<ScopedLspServerConfig> = {}): ScopedLspServerConfig {
	return {
		command: 'pyright-langserver',
		extensionToLanguage: { '.py': 'python' },
		scope: 'builtin',
		source: 'builtin',
		...overrides,
	};
}

describe('expandEnvPlaceholders', () => {
	it('替换已定义变量并把未定义变量替换为空串', () => {
		process.env.YUNA_TEST_VAR = 'hello';
		try {
			expect(expandEnvPlaceholders('${YUNA_TEST_VAR}/x')).toBe('hello/x');
			expect(expandEnvPlaceholders('${YUNA_NOT_DEFINED_XYZ}/x')).toBe('/x');
		} finally {
			delete process.env.YUNA_TEST_VAR;
		}
	});
});

describe('resolveLspServerSpec', () => {
	it('缺省 args 为空数组并保留命令', () => {
		const spec = resolveLspServerSpec('py', mkConfig(), '/ws');
		expect(spec.serverId).toBe('py');
		expect(spec.command).toBe('pyright-langserver');
		expect(spec.args).toEqual([]);
	});

	it('显式 args 原样透传', () => {
		const spec = resolveLspServerSpec('py', mkConfig({ args: ['--stdio'] }), '/ws');
		expect(spec.args).toEqual(['--stdio']);
	});

	it('cwd 优先取 workspaceFolder（含环境变量占位符展开）', () => {
		process.env.YUNA_TEST_DIR = 'D:/venv';
		try {
			const config = mkConfig({ workspaceFolder: '${YUNA_TEST_DIR}/sub', cwdRelative: 'ignored' });
			expect(resolveLspServerSpec('py', config, '/ws').cwd).toBe('D:/venv/sub');
		} finally {
			delete process.env.YUNA_TEST_DIR;
		}
	});

	it('cwdRelative 相对工作区根解析', () => {
		const config = mkConfig({ cwdRelative: 'tools/lsp' });
		expect(resolveLspServerSpec('py', config, '/ws').cwd).toBe(path.resolve('/ws', 'tools/lsp'));
	});

	it('无 cwd 配置时回落工作区根；无工作区时不设置 cwd', () => {
		expect(resolveLspServerSpec('py', mkConfig(), '/ws').cwd).toBe('/ws');
		expect(resolveLspServerSpec('py', mkConfig(), '').cwd).toBeUndefined();
	});

	it('env 逐项展开占位符', () => {
		process.env.YUNA_TEST_VAR2 = 'v';
		try {
			const config = mkConfig({ env: { A: '${YUNA_TEST_VAR2}', B: 'plain' } });
			expect(resolveLspServerSpec('py', config, '/ws').env).toEqual({ A: 'v', B: 'plain' });
		} finally {
			delete process.env.YUNA_TEST_VAR2;
		}
	});

	it('未声明 env 时不设置 env 字段', () => {
		expect(resolveLspServerSpec('py', mkConfig(), '/ws').env).toBeUndefined();
	});

	it('单服务器请求超时透传到启动参数', () => {
		expect(resolveLspServerSpec('py', mkConfig({ requestTimeoutMs: 45_000 }), '/ws').requestTimeoutMs).toBe(45_000);
		expect(resolveLspServerSpec('py', mkConfig(), '/ws').requestTimeoutMs).toBeUndefined();
	});
});

describe('resolveSessionSpec', () => {
	it('守护器下发的对齐空闲阈值覆盖缺省值', () => {
		const spec = resolveSessionSpec({
			serverId: 'py',
			config: mkConfig(),
			workspaceRoot: '/ws',
			serverIdleTimeoutMs: 123_000,
		});
		expect(spec.idleTimeoutMs).toBe(123_000);
	});

	it('未下发对齐阈值时保持启动参数缺省', () => {
		const spec = resolveSessionSpec({ serverId: 'py', config: mkConfig(), workspaceRoot: '/ws' });
		expect(spec.idleTimeoutMs).toBeUndefined();
	});
});
