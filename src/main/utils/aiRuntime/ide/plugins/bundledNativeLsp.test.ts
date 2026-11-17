// info 系统 Rust/C++ 语言服务器探测单元测试（注入可执行文件解析器）
import { getBuiltinNativeScopedServers } from './bundledNativeLsp';

describe('getBuiltinNativeScopedServers', () => {
	it('发现 rust-analyzer 与 clangd 时生成内置配置', () => {
		const servers = getBuiltinNativeScopedServers({
			resolveExecutable: (name) => (name === 'rust-analyzer' ? '/usr/bin/rust-analyzer' : '/usr/bin/clangd'),
		});
		expect(servers['plugin:yuna-builtin:rust-analyzer']).toMatchObject({
			command: '/usr/bin/rust-analyzer',
			extensionToLanguage: { '.rs': 'rust' },
			scope: 'builtin',
		});
		expect(servers['plugin:yuna-builtin:clangd']).toMatchObject({
			command: '/usr/bin/clangd',
			scope: 'builtin',
		});
		expect(servers['plugin:yuna-builtin:clangd']!.extensionToLanguage['.cpp']).toBe('cpp');
	});

	it('可执行文件缺失时不生成对应条目', () => {
		expect(getBuiltinNativeScopedServers({ resolveExecutable: () => null })).toEqual({});
	});
});
