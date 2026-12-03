// info 服务器热重载策略纯函数测试
import { isMethodNotFoundError, lspServerFamilyOf, planLspServerReload } from './lspServerReloadCore';

describe('lspServerFamilyOf', () => {
	it('按可执行文件基名识别 rust-analyzer 与 clangd', () => {
		expect(lspServerFamilyOf('rust-analyzer')).toBe('rust');
		expect(lspServerFamilyOf('C:\\tools\\rust-analyzer.exe')).toBe('rust');
		expect(lspServerFamilyOf('/usr/bin/clangd-18')).toBe('clang');
		expect(lspServerFamilyOf('clangd.exe')).toBe('clang');
	});

	it('TypeScript 语言服务器单独成族（tsserver 子进程可能先于 wrapper 退出）', () => {
		expect(lspServerFamilyOf('typescript-language-server')).toBe('typescript');
		expect(lspServerFamilyOf('C:\\tools\\typescript-language-server.cmd')).toBe('typescript');
	});

	it('其他服务器归为通用家族', () => {
		expect(lspServerFamilyOf('gopls')).toBe('generic');
	});
});

describe('planLspServerReload', () => {
	it('rust-analyzer 的 crate 集合不变时原地重载', () => {
		expect(
			planLspServerReload({
				command: 'rust-analyzer',
				initialCargoManifests: ['/ws/Cargo.toml'],
				currentCargoManifests: ['/ws/Cargo.toml'],
			})
		).toEqual({ kind: 'request', method: 'rust-analyzer/reloadWorkspace' });
	});

	it('新增或删除 Cargo.toml 时重启服务器', () => {
		expect(
			planLspServerReload({
				command: 'rust-analyzer',
				initialCargoManifests: ['/ws/Cargo.toml'],
				currentCargoManifests: ['/ws/Cargo.toml', '/ws/crates/a/Cargo.toml'],
			})
		).toEqual({ kind: 'restart', reason: 'crates-changed' });
	});

	it('clangd 与其他服务器走配置刷新', () => {
		expect(
			planLspServerReload({
				command: 'clangd',
				initialCargoManifests: ['/ws/Cargo.toml'],
				currentCargoManifests: [],
			})
		).toEqual({ kind: 'configure' });
	});

	it('TypeScript 服务器 reload 时重启以重建 tsserver 子进程', () => {
		expect(
			planLspServerReload({
				command: 'typescript-language-server',
				initialCargoManifests: [],
				currentCargoManifests: [],
			})
		).toEqual({ kind: 'restart', reason: 'language-server-exit' });
	});
});

describe('isMethodNotFoundError', () => {
	it('识别未实现方法错误', () => {
		expect(isMethodNotFoundError(new Error('Method not found'))).toBe(true);
		expect(isMethodNotFoundError(Object.assign(new Error('x'), { code: -32601 }))).toBe(true);
		expect(isMethodNotFoundError(new Error('boom'))).toBe(false);
	});
});
