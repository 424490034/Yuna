import {
	IdeMcpUrlHandler,
	McpResourceNotFoundError,
	setMcpResourceProvider,
	type McpResourceProvider,
} from './ideMcpUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';

/** 构造测试提供方（一台已连 server） */
function makeProvider(): McpResourceProvider {
	return {
		getConnectedServers: () => ['notes'],
		getServerResources: (name) =>
			name === 'notes' ? { resources: [{ uri: 'notes://x' }], templates: [] } : undefined,
		readServerResource: async (_name, uri) => ({ contents: [{ text: `content of ${uri}` }] }),
	};
}

describe('mcp:// 类型化未命中错误', () => {
	const handler = new IdeMcpUrlHandler();

	afterEach(() => {
		setMcpResourceProvider(undefined);
	});

	it('McpResourceNotFoundError：错误名固定且为 Error 子类', () => {
		const error = new McpResourceNotFoundError('missing');
		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe('McpResourceNotFoundError');
		expect(error.message).toBe('missing');
	});

	it('resolve 未命中：抛 McpResourceNotFoundError 并列可用资源', async () => {
		setMcpResourceProvider(makeProvider());
		const failure = handler.resolve(parseInternalUrl('mcp://missing://x'));
		await expect(failure).rejects.toBeInstanceOf(McpResourceNotFoundError);
		await expect(handler.resolve(parseInternalUrl('mcp://missing://x'))).rejects.toThrow(
			/No MCP server has resource[\s\S]*notes:\/\/x/,
		);
	});
});
