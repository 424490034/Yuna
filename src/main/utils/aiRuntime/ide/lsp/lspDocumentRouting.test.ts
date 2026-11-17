import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import {
	listLspServerIdsForExtension,
	lspExtensionOfPath,
	normalizeLspExtension,
	routeLspServer,
	routeLspServers,
} from './lspDocumentRouting';

/** 构造最小可用的 server 配置 */
function mkServer(
	scope: ScopedLspServerConfig['scope'],
	extensionToLanguage: Record<string, string>
): ScopedLspServerConfig {
	return { command: 'x', extensionToLanguage, scope, source: scope };
}

describe('normalizeLspExtension', () => {
	it('补前导点并统一小写', () => {
		expect(normalizeLspExtension('py')).toBe('.py');
		expect(normalizeLspExtension('.PY')).toBe('.py');
		expect(normalizeLspExtension('  .Ts  ')).toBe('.ts');
	});
});

describe('lspExtensionOfPath', () => {
	it('取含点小写扩展名', () => {
		expect(lspExtensionOfPath('a.ts')).toBe('.ts');
		expect(lspExtensionOfPath('dir/b.PY')).toBe('.py');
		expect(lspExtensionOfPath('C:\\proj\\main.go')).toBe('.go');
		expect(lspExtensionOfPath('a.tar.gz')).toBe('.gz');
	});

	it('无扩展名与点开头文件名返回空串', () => {
		expect(lspExtensionOfPath('Dockerfile')).toBe('');
		expect(lspExtensionOfPath('.env')).toBe('');
		expect(lspExtensionOfPath('src/')).toBe('');
	});
});

describe('routeLspServer', () => {
	it('按扩展名归属到唯一 server', () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		expect(routeLspServer(servers, 'src/a.py')).toEqual({
			serverId: 'py',
			config: servers.py,
			languageId: 'python',
			isLinter: false,
		});
	});

	it('配置键未带前导点同样可路由', () => {
		const servers = { py: mkServer('builtin', { py: 'python' }) };
		expect(routeLspServer(servers, 'a.py')?.languageId).toBe('python');
	});

	it('无匹配扩展名或无扩展名时返回 null（调用方静默跳过）', () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		expect(routeLspServer(servers, 'a.txt')).toBeNull();
		expect(routeLspServer(servers, 'Dockerfile')).toBeNull();
		expect(routeLspServer({}, 'a.py')).toBeNull();
	});

	it('多 server 声明同一扩展名时按来源层优先级择一', () => {
		const servers = {
			builtinTs: mkServer('builtin', { '.ts': 'typescript' }),
			settingsTs: mkServer('settings', { '.ts': 'typescript' }),
			pluginTs: mkServer('dynamic', { '.ts': 'typescript' }),
		};
		expect(routeLspServer(servers, 'a.ts')?.serverId).toBe('pluginTs');
	});

	it('同来源层冲突按 serverId 升序取首个（结果稳定可复现）', () => {
		const servers = {
			zeta: mkServer('dynamic', { '.go': 'go' }),
			alpha: mkServer('dynamic', { '.go': 'go' }),
		};
		expect(routeLspServer(servers, 'a.go')?.serverId).toBe('alpha');
	});
});

describe('routeLspServers', () => {
	it('主服务器在前，linter 依次在后', () => {
		const servers = {
			eslint: { ...mkServer('dynamic', { '.ts': 'typescript' }), isLinter: true },
			ts: mkServer('settings', { '.ts': 'typescript' }),
			biome: { ...mkServer('dynamic', { '.ts': 'typescript' }), isLinter: true },
		};
		expect(routeLspServers(servers, 'a.ts').map((route) => route.serverId)).toEqual(['ts', 'biome', 'eslint']);
		expect(routeLspServers(servers, 'a.ts')[0]!.isLinter).toBe(false);
	});

	it('只有 linter 时首个 linter 顶替主位', () => {
		const servers = {
			eslint: { ...mkServer('dynamic', { '.ts': 'typescript' }), isLinter: true },
			biome: { ...mkServer('settings', { '.ts': 'typescript' }), isLinter: true },
		};
		const routes = routeLspServers(servers, 'a.ts');
		expect(routes.map((route) => route.serverId)).toEqual(['eslint', 'biome']);
		expect(routeLspServer(servers, 'a.ts')?.serverId).toBe('eslint');
	});

	it('无扩展名或无匹配时返回空数组', () => {
		const servers = { ts: mkServer('settings', { '.ts': 'typescript' }) };
		expect(routeLspServers(servers, 'Dockerfile')).toEqual([]);
		expect(routeLspServers(servers, 'a.py')).toEqual([]);
	});
});

describe('listLspServerIdsForExtension', () => {
	it('按优先级降序、同层 id 升序返回候选', () => {
		const servers = {
			zeta: mkServer('dynamic', { '.ts': 'typescript' }),
			alpha: mkServer('builtin', { '.ts': 'typescript' }),
			mid: mkServer('settings', { '.ts': 'typescript' }),
			other: mkServer('dynamic', { '.py': 'python' }),
		};
		expect(listLspServerIdsForExtension(servers, 'ts')).toEqual(['zeta', 'mid', 'alpha']);
	});
});
