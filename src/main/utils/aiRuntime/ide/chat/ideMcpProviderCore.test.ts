import {
	clearMcpCatalogCache,
	createIdeMcpResourceProvider,
} from './ideMcpProviderCore';

/** 状态变更监听器捕获桩（订阅回调记录） */
let statusListener: ((event: { serverId: string }) => void) | undefined;

/** 运行时发现计数（验证目录重取） */
let listCalls = 0;

// info 以最小桩替换重量级 MCP 运行时（订阅、目录发现、读取）
jest.mock('../../mcp/McpClientRuntime', () => ({
	McpClientRuntime: {
		getAllRuntimeInfos: () => ({ notes: { status: 'connected' } }),
		onStatusChanged: (listener: (event: { serverId: string }) => void) => {
			statusListener = listener;
			return () => {
				statusListener = undefined;
			};
		},
		listDiscoveredResources: async () => {
			listCalls += 1;
			return [{ uri: `notes://v${listCalls}` }];
		},
		listDiscoveredResourceTemplates: async () => [{ uriTemplate: 'notes://item/{id}' }],
		readResource: async (_name: string, uri: string) => ({
			uri,
			contents: [{ uri, text: `content ${uri}` }],
		}),
	},
}));

describe('ideMcpProviderCore：资源目录缓存与状态失效接线', () => {
	beforeEach(() => {
		statusListener = undefined;
		listCalls = 0;
		clearMcpCatalogCache();
	});

	it('createIdeMcpResourceProvider：接线状态变更 → 目录缓存失效', async () => {
		const provider = createIdeMcpResourceProvider();
		expect(statusListener).toBeDefined();
		await provider.ensureServerResources?.('notes');
		expect(provider.getServerResources('notes')?.resources[0]?.uri).toBe('notes://v1');
		// info 连接状态变化（重连/换配置）后缓存必须失效
		statusListener?.({ serverId: 'notes' });
		expect(provider.getServerResources('notes')).toBeUndefined();
		// info 下一次 ensure 重取目录（新连接的新广告）
		await provider.ensureServerResources?.('notes');
		expect(provider.getServerResources('notes')?.resources[0]?.uri).toBe('notes://v2');
	});

	it('ensureServerResources：目录含 URI 模板（模板匹配路径消费）', async () => {
		const provider = createIdeMcpResourceProvider();
		await provider.ensureServerResources?.('notes');
		expect(provider.getServerResources('notes')?.templates).toEqual([{ uriTemplate: 'notes://item/{id}' }]);
	});

	it('getConnectedServers：仅列已连接 server', () => {
		const provider = createIdeMcpResourceProvider();
		expect(provider.getConnectedServers()).toEqual(['notes']);
	});

	it('重复 create 不重复订阅（守卫幂等）', () => {
		createIdeMcpResourceProvider();
		const first = statusListener;
		createIdeMcpResourceProvider();
		expect(statusListener).toBe(first);
	});
});
